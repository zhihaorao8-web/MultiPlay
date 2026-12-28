"""Local Chromium regression. No server, platform SDK calls, accounts or device required."""
import json
import mimetypes
import re
import shutil
import sys
import uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path('.local/phase4').resolve()
evidence = root / 'evidence'
entries = {target:root/target for target in ('douyin','xhs')}
if '--run' in sys.argv:
    from reader_zip import inspect_zip, sha
    rid = sys.argv[sys.argv.index('--run')+1]
    if not re.fullmatch('[0-9a-f]{32}',rid):
        raise ValueError('Invalid run')
    run = root.parent/'phase5/runs'/rid
    evidence = run/'browser'/uuid.uuid4().hex
    # Douyin browser fixture exercises the exact conversion input, not a replacement for ZIP preview.
    entries = {'douyin':run/'work/douyin','xhs':evidence/'unpacked'}
    manifest = json.loads((run/'manifest.json').read_bytes())
    for target in entries:
        report = json.loads((run/target/'report.json').read_bytes())
        info,files = inspect_zip(run/target/'package.zip',target,shutil.which('node'))
        assert report['status']=='ok' and info['artifactDigest']==report['artifactDigest']
        if target=='xhs':
            for key,raw in files.items():
                dest = entries[target]/key
                dest.parent.mkdir(parents=True,exist_ok=True)
                dest.write_bytes(raw)
        else:
            for key,value in manifest['files'].items():
                group,name = key.split('/',1)
                if group=='tools' or name.startswith('xhs/'):
                    continue
                assert sha((entries[target]/name.removeprefix('douyin/')).read_bytes())==value
evidence.mkdir(exist_ok=True)
origin = 'http://localhost/'
host = """
window.sent = [];
window.texts = [];
const proto = CanvasRenderingContext2D.prototype, draw = proto.fillText;
proto.fillText = function(s,...args) {
  texts.push(String(s)); if (texts.length > 2000) texts.splice(0,1000);
  return draw.call(this,s,...args);
};
let scene = 'feed';
window.change = (name, visible = true) => {
  scene = name;
  window.lifecycle({visible,scene,type:visible?'scene':'hide'});
};
window.dy = {
  deferFeedReady:()=>()=>sent.push('ready'),
  watchSafeArea(cb){ window.layout=cb; cb(null); return {supportsChanges:true,unsubscribe(){}}; },
  onLifecycleChange(cb){ window.lifecycle=cb; change(scene); },
  enterDetail:async()=>{sent.push('enter'); if (mode==='deny') throw Error(); change('detail');},
  loadArchive:async()=>({ok:true,exist:!!window.record,archive:window.record}),
  saveArchive:async text => {sent.push('write'); window.record=text;return {ok:true};},
  vibrateShort(){ sent.push('pulse'); }
};
window.xhs = {
 launchOptions:{miniToolEnv:{buildVersion:9550001}},
 miniTool:{
  async getWindowInfo(){return {errMsg:'getWindowInfo:ok',
    safeArea:{left:0,top:25,right:innerWidth,bottom:innerHeight-18},
    menuButtons:{capsule:{left:innerWidth-98,top:28,right:innerWidth-8,bottom:69}},
    gestureArea:{left:0,top:0,right:16,bottom:innerHeight}};},
  async getStorage(){sent.push('read');return {errMsg:'getStorage:ok',data:window.record||''};},
  async setStorage({data}){sent.push('write'); if(mode==='deny') throw Error();
    window.record=data; return {errMsg:'setStorage:ok'};},
  async vibrateShort(){sent.push('pulse');return {errMsg:'vibrateShort:ok'};}
 }
};
if (target==='xhs') delete window.dy;
else delete window.xhs;
if (mode==='absent') {delete window.xhs;delete window.dy;}
"""
state = """() => {
 const a = window.reader, v = a.store.view(), w = innerWidth, h = innerHeight;
 const k = Math.min(w/720,h/1560), x=(w-k*720)/2, y=(h-k*1560)/2;
 const rects={};
 for(const [key,b] of Object.entries(a.hitboxes))
   rects[key]=[x+b.x*k,y+b.y*k,b.width*k,b.height*k];
 return {id:v.node.id, revision:v.revision, end:v.node.ending?.key, flags:v.flags,
  choices:v.node.choices?.length,rects, font:a.font, gate:a.store.view(true).gate};
}"""

def launch(browser, target, folder, mode='ok', record=None, size=(390,844), js=True):
    page = browser.new_page(viewport=dict(width=size[0],height=size[1]), has_touch=True,
                            device_scale_factor=1, java_script_enabled=js)
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    def serve(route):
        url = urlsplit(route.request.url)
        if url.netloc != 'localhost':
            errors.append('outside origin')
            return route.abort()
        file = (folder / url.path.lstrip('/')).resolve()
        if not file.is_relative_to(folder) or not file.is_file():
            return route.fulfill(status=404, body='missing')
        if file.name == 'douyin-interact-bridge-sdk.js':
            return route.fulfill(content_type='text/javascript', body='/* host fixture */')
        if file.suffix == '.js':
            # Test observation only. All actions below go through real canvas event handlers.
            script = file.read_text('utf8').replace('const app = {', 'const app = window.reader = {')
            return route.fulfill(content_type='text/javascript',body=script)
        return route.fulfill(body=file.read_bytes(),content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')
    page.route('**/*', serve)
    page.add_init_script('window.target='+json.dumps(target)+';window.mode='+json.dumps(mode)+
                         ';window.record='+json.dumps(record)+';'+host)
    page.goto(origin+'index.html')
    if js and not (mode=='absent' and target=='douyin'):
        try:
            page.wait_for_function("window.reader && reader.store && reader.font.includes('GameFont')")
        except Exception:
            print(errors, page.locator('body').inner_text()[:180])
            raise
    assert not errors, errors
    page.failures = errors
    return page

def read(page):
    assert not page.failures, page.failures
    return page.evaluate(state)

def tap(page, action='stage'):
    view = read(page)
    w,h = page.viewport_size.values()
    x,y = w/2,h*.44
    if action != 'stage':
        left,top,width,height = view['rects'][action]
        x,y = left+width/2,top+height/2
    page.touchscreen.tap(x,y)
    page.evaluate('new Promise(done => requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
    return read(page)

def shot(page, name):
    page.screenshot(path=evidence/(name+'.png'))
    return read(page)

def next_line(page):
    prev = read(page)
    result = tap(page)
    if prev['id']==result['id']:
        result = tap(page)
    assert result['id']!=prev['id'], (prev,result)
    return result

def baseline(browser, target, folder):
    p = launch(browser,target,folder)
    entries = {}
    p.wait_for_timeout(1700)
    entries['start'] = shot(p,target+'-start')
    for _ in range(3):
        next_line(p)
    p.wait_for_timeout(1800)
    entries['choice'] = shot(p,target+'-choice')
    assert entries['choice']['id']=='s04'
    assert tap(p,'choice0')['id']=='s05a'
    p.wait_for_timeout(1800)
    if target!='xhs':
        entries['gate'] = shot(p,target+'-gate')
        assert tap(p)['id']=='s05a'
        tap(p,'detail')
        p.wait_for_function("!reader.hitboxes.detail")
    assert next_line(p)['id']=='s06a'
    entries['back'] = shot(p,target+'-back')
    assert tap(p,'back')['id']=='s05a'
    if target!='xhs':
        p.evaluate("change('feed')")
        p.wait_for_function("!!reader.hitboxes.detail")
        assert read(p)['id']=='s05a' and 'detail' in read(p)['rects']
        assert p.evaluate("sent.filter(v=>v==='ready').length")==1
    p.wait_for_function("window.record && JSON.parse(record).current==='s05a'",timeout=7200)
    saved = p.evaluate('record')
    p.close()
    p = launch(browser,target,folder,record=saved)
    p.wait_for_function("reader.store.view().node.id==='s05a'")
    p.close()
    (evidence/(target+'.json')).write_text(json.dumps(entries,ensure_ascii=False,indent=2),'utf8')
    print(target,'opening, choice, back, restore OK',flush=True)
    return entries

def edges(browser):
    p = launch(browser,'xhs',entries['xhs'],js=False)
    assert p.locator('#opening').is_visible()
    assert '阅读示例' in p.locator('h1').inner_text()
    p.screenshot(path=evidence/'xhs-static.png')
    p.close()
    for target in ('douyin','xhs'):
        p = launch(browser,target,entries[target],size=(320,640))
        if target=='douyin':
            p.evaluate("""layout({safeArea:{left:15,right:305,top:48,bottom:601},
              avoidAreas:[{left:265,right:320,top:395,bottom:620}]})""")
        p.wait_for_timeout(150)
        p.mouse.move(160,280)
        p.mouse.down()
        p.mouse.move(230,280)
        p.mouse.up()
        assert read(p)['revision']==0
        for _ in range(3):
            next_line(p)
        p.wait_for_timeout(1600)
        narrow = shot(p,target+'-narrow')
        assert 'choice0' in narrow['rects'] and 'choice1' in narrow['rects']
        for x,y,w,h in narrow['rects'].values():
            if target=='douyin':
                assert x>=14.99 and x+w<=305.01 and y>=47.99 and y+h<=601.01
                assert y+h<=395.01 or x+w<=265.01
            else:
                assert x>=15.99 and y>=76.99 and y+h<=620.01 and x+w<=308.01
        assert tap(p,'choice1')['id']=='s05b'
        p.close()
        p = launch(browser,target,root/'probe'/target)
        for _ in range(2):
            next_line(p)
        assert read(p)['id']=='s03'
        p.wait_for_function("texts.join('').includes('试读文本')")
        p.wait_for_timeout(1200)
        shot(p,target+'-probe')
        p.close()
        p = launch(browser,target,entries[target],mode='absent')
        if target=='douyin':
            assert p.evaluate("!window.reader && texts.some(v=>v.includes('未连接'))")
        else:
            assert next_line(p)['id']=='s02'
            p.wait_for_function("texts.some(v=>v.includes('存档不可用'))")
            assert not p.evaluate('record || localStorage.length || sessionStorage.length')
        p.close()
        p = launch(browser,target,entries[target],mode='deny',size=(320,640))
        if target=='douyin':
            tap(p,'detail')
            assert 'detail' in read(p)['rects']
            assert p.evaluate("sent.includes('enter') && texts.some(v=>v.includes('未能进入详情'))")
            p.evaluate("change('feed',false)")
            for _ in range(2):
                assert tap(p)['id']=='s01'
            p.evaluate("change('feed')")
        else:
            p.evaluate("window.dispatchEvent(new Event('pagehide'))")
            for _ in range(2):
                assert tap(p)['id']=='s01'
            p.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
            assert next_line(p)['id']=='s02'
            p.wait_for_function("texts.some(v=>v.includes('未能保存'))")
            assert not p.evaluate('record || localStorage.length || sessionStorage.length')
        p.close()
        p = launch(browser,target,entries[target],record='broken')
        assert next_line(p)['id']=='s02'
        assert p.evaluate("record==='broken' && !sent.includes('write') && texts.some(v=>v.includes('存档异常'))")
        p.close()
        print(target, 'dialogue drawn, absent host, denial and corrupt save OK',flush=True)

def paths(browser):
    fn = Path('scripts/reader-paths.js').read_text('utf8')
    for first in range(2):
        for route in range(2):
            results = []
            for target in ('original','douyin','xhs'):
                folder = root/'original/games/reader-demo' if target=='original' else entries[target]
                p = launch(browser,target,folder,size=(320,640) if first else (390,844))
                value = p.evaluate(fn,dict(first=first,route=route,feed=target!='xhs'))
                assert not p.failures, p.failures
                assert value['ending']=='AB'[route]
                assert value['flags']==['first'+'AB'[first],'route'+'AB'[route]]
                results.append(value)
                p.close()
            assert results[0]==results[1]==results[2],results
            (evidence/f'path-{first}-{route}.json').write_text(json.dumps(results[0]),'utf8')
            print(first, route, len(value['nodes']), value['ending'], 'original = douyin = xhs',flush=True)

def gallery(browser):
    groups = [
        ('首个选择', '抖音保留进入完整剧情的入口。小红书直接阅读，可回看上一句。',
         ['original-choice','douyin-choice','xhs-choice']),
        ('开始阅读', '小红书的静态首屏在禁用脚本时仍可见。',['douyin-start','xhs-start','xhs-static']),
        ('试读与回看', '抖音在首次选择反馈后停顿。完整阅读页面使用相同的回看规则。',
         ['douyin-gate','douyin-back','xhs-back']),
        ('窄屏避让', '320 × 640，抖音预留右侧操作区，小红书预留顶部胶囊与侧滑区。',
         ['douyin-narrow','xhs-narrow']),
        ('临时对白', '仅测试副本改动一处，常规入口保留原文。',['douyin-probe','xhs-probe']),
    ]
    labels = {'original':'原版','douyin':'抖音小站','xhs':'小红书小工具'}
    html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>阅读示例 · 双端画面对照</title><style>
    body{margin:5% auto;padding:0 5%;max-width:1080px;background:#0b1524;color:#eef4ff;font:16px/1.55 system-ui}
    h1,h2{margin:0}p{color:#b1c4db;margin:.4em 0 1.4em}small,figcaption{color:#82dce9}
    section{margin:3em 0;border-top:1px solid #354962;padding-top:2em}
    div{display:flex;gap:2%;flex-wrap:wrap}figure{width:32%;margin:0}img{width:100%;border-radius:10px}
    figcaption{margin:0 0 .6em}@media(max-width:700px){figure{width:49%;margin-bottom:1em}}
    </style><small>MULTIPLAY　 /　 04</small><h1>阅读示例 · 双端画面对照</h1>
    <p>本机 Chromium 与模拟宿主。四条路径各 45 个节点，原版与两端的节点和结局一致。点击图片查看原尺寸。</p>"""
    for heading, note, names in groups:
        html += f'<section><h2>{heading}</h2><p>{note}</p><div>'
        for name in names:
            label = labels[name.split('-')[0]] + (' · 禁用脚本' if name=='xhs-static' else '')
            html += (f'<figure><figcaption>{label}</figcaption><a href="{name}.png">'
                     f'<img alt="{heading} {label}" src="{name}.png"></a></figure>')
        html += '</div></section>'
    dest = evidence/'index.html'
    dest.write_text(html+'</html>',encoding='utf8')
    page = browser.new_page()
    page.goto(dest.as_uri())
    assert page.evaluate('Array.from(document.images).every(i=>i.naturalWidth>0)')
    page.close()

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    if '--edges' in sys.argv:
        edges(browser)
        browser.close()
        sys.exit()
    if '--paths' in sys.argv:
        paths(browser)
        browser.close()
        sys.exit()
    original = baseline(browser,'original',root/'original/games/reader-demo')
    if '--original' not in sys.argv:
        current = baseline(browser,'douyin',entries['douyin'])
        assert current==original,(current,original)
        baseline(browser,'xhs',entries['xhs'])
        edges(browser)
        paths(browser)
        if '--run' not in sys.argv:
            gallery(browser)
        else:
            (evidence/'verified.json').write_text(json.dumps(dict(runId=rid,sourceDigest=manifest['sourceDigest'],
                chrome=browser.version,paths=4,narrow=True,restore=True,background=True,host='fixture')),'utf8')
            print('Browser regression OK',evidence.name)
    browser.close()
