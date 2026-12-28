"""Run only the known travel fixture in offline browser contexts. No platform processes."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
import hashlib
import json
import os
import subprocess
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT/'.local/phase10-canvas'
HOME = BASE/'MultiPlay'
env = dict(os.environ,LOCALAPPDATA=str(BASE),MULTIPLAY_OFFICIAL_BUILD='',MULTIPLAY_DOUYIN_LOCAL='')
assert HOME.resolve()==HOME


def cli(action,*args):
    p = subprocess.run(['node','dist/cli.js',action,'--project','travel-canvas',*args,'--json'],
                       cwd=ROOT,env=env,capture_output=True,timeout=60)
    r = json.loads(p.stdout)
    assert r['status']=='ok',r
    return r['results']


def verify(r):
    package = HOME/r['packageRef']
    report = json.loads((HOME/r['reportRef']).read_bytes())
    assert hashlib.sha256(package.read_bytes()).hexdigest()==r['artifactDigest']==report['artifactDigest']
    with zipfile.ZipFile(package) as z:
        files = {name:z.read(name) for name in z.namelist()}
        assert {k:hashlib.sha256(v).hexdigest() for k,v in files.items()}==report['files']
        assert not any('mock' in name or 'preview' in name for name in files)
    return files


dy,xhs = cli('check')
known = subprocess.check_output(['node','--input-type=module','-e',
    "import {scan} from './dist/registry/files.js';console.log(scan('samples/travel-canvas').digest)"],cwd=ROOT)
assert dy['sourceDigest']==known.decode().strip()
rid = dy['runId']
assert xhs['runId']==rid and dy['sourceDigest']==xhs['sourceDigest']
out = HOME/'artifacts/travel-canvas/runs'/rid
a,b = verify(dy),verify(xhs)
assert set(a)&set(b)=={'app/list.js','index.html'} and a['app/list.js']==b['app/list.js']
assert 'src/xhs/view.js' in b and 'scenes/detail.js' in a
assert all(b'localStorage' not in raw and b'document.' not in raw for k,raw in a.items() if k.endswith('.js') and 'sdk' not in k)
previews = cli('preview','--run',rid)
screen,web = [HOME/r['evidence']['ref'] for r in previews]
for entry,files in [(screen,a),(web,b)]:
    assert entry.resolve().is_relative_to(out)
    assert all((entry.parent/k).read_bytes()==raw for k,raw in files.items())
# file:// module fetch is restricted. Resolve the unmodified detail module from its ZIP bytes.
module = 'data:text/javascript;base64,'+base64.b64encode(a['scenes/detail.js']).decode()
screen.with_name('review-main.js').write_bytes(a['main.js'].replace(b"'./scenes/detail.js'",json.dumps(module).encode()))
mock = screen.with_name('review.html')
shutil.copyfile(ROOT/'scripts/canvas-mock.js',screen.with_name('canvas-mock.js'))
mock.write_text(screen.read_text(encoding='utf8').replace('src="main.js"','src="review-main.js"')
                .replace('douyin-interact-bridge-sdk.js','canvas-mock.js'),encoding='utf8')
key = 'offline-travel-v12'
rows = []
probe = """
const proto = CanvasRenderingContext2D.prototype;
const paint = proto.fillText, fill = proto.fillRect;
proto.fillRect=function(...args){
  if(args[0]===0&&args[1]===0) window.labels=[];
  return fill.apply(this,args);
};
proto.fillText=function(value,x,y,...rest){
  labels.push([value,x,y]);
  return paint.call(this,value,x,y,...rest);
};
"""
def find(label):
    try:
        page.wait_for_function('s=>window.labels && labels.some(t=>t[0]===s)',arg=label)
    except Exception:
        print(label,page.evaluate('window.labels'),errors,page.evaluate('location.hash'))
        raise
    return page.evaluate('s=>labels.find(t=>t[0]===s).slice(1)',label)


def tap(label):
    x,y = find(label)
    assert 8<x<width-8 and 36<y<height-18,(label,x,y)
    page.touchscreen.tap(x,y)


def save(name):
    file = name+'-'+str(width)+'.png'
    page.screenshot(path=out/file)
    return file


def stored(count):
    page.wait_for_function("n=>localStorage.getItem('offline-travel-v12')!==null && JSON.parse(localStorage.getItem('offline-travel-v12')).length===n",arg=count)


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width,height,dpr in [(320,640,1),(390,844,2),(844,390,3)]:
        errors = []
        ctx = browser.new_context(viewport=dict(width=width,height=height),has_touch=True,offline=True,device_scale_factor=dpr)
        page = ctx.new_page()
        page.set_default_timeout(7000)
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.on('console',lambda msg:print(msg.text[:160]) if msg.type=='error' else None)
        page.add_init_script(probe)
        page.goto(mock.as_uri())
        find('打开清单')
        assert page.evaluate("document.querySelector('canvas').width")==width*min(2,dpr)
        feed = save('feed')
        tap('打开清单')
        find('清单还是空的，先选一件物品吧。')
        if width==390:
            # Drag cancellation and an extra end event must not add an item.
            x,y = find('证件')
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x+30,y)
            page.mouse.move(x,y)
            page.mouse.up()
            page.locator('canvas').dispatch_event('touchend',{'touches':[],'changedTouches':[]})
            find('已装好 0 / 0')
        tap('证件')
        tap('＋ 雨伞')
        tap('＋ 雨伞')
        tap('衣物')
        tap('外套')
        find('已装好 0 / 3')
        tap('删除')
        find('已装好 0 / 2')
        tap('随身')
        tap('雨伞')
        find('已装好 1 / 2')
        page.go_back()
        find('打开清单')
        tap('打开清单')
        find('已装好 1 / 2')
        stored(2)
        page.reload()
        find('已装好 1 / 2')
        saved = save('douyin')
        if width==844:
            tap('下一页')
            find('2 / 2')
            tap('上一页')
            find('1 / 2')
        tap('全部清空')
        stored(0)
        page.reload()
        find('已装好 0 / 0')
        if width==390:
            save('empty')
            page.evaluate("localStorage.setItem('offline-travel-v12','bad')")
            page.reload()
            find('无法读取，修改仅本次有效')
            tap('＋ 雨伞')
            find('已装好 0 / 1')
            assert page.evaluate("localStorage.getItem('offline-travel-v12')")=='bad'
        page.goto(web.as_uri())
        page.get_by_role('textbox').fill('旅行手帐')
        page.get_by_text('添加',exact=True).tap()
        page.locator('#rain').tap()
        page.get_by_text('旅行手帐',exact=True).tap()
        page.reload()
        assert page.locator('#count').inner_text()=='已装好 1 / 2'
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        red = save('xhs')
        page.get_by_role('button',name='删除雨伞').tap()
        page.locator('#clear').tap()
        page.reload()
        assert page.locator('#count').inner_text()=='已装好 0 / 0'
        if width==390:
            page.add_init_script("""window.xhs={launchOptions:{miniToolEnv:{buildVersion:9500000}},miniTool:{
              getWindowInfo(){return {errMsg:'getWindowInfo:ok',safeArea:{top:32},menuButtons:{menu:{bottom:76}}}},
              getStorage(){return {errMsg:'getStorage:ok',data:localStorage.mock||null}},
              setStorage({data}){localStorage.mock=data;return {errMsg:'setStorage:ok'}}
            }}""")
            page.reload()
            page.get_by_role('textbox').fill('随行杯')
            page.get_by_text('添加',exact=True).tap()
            page.locator('#rain').tap()
            page.wait_for_function('JSON.parse(localStorage.mock||"[]").length===2')
            page.reload()
            page.get_by_text('随行杯',exact=True).wait_for()
            page.locator('#clear').tap()
            page.wait_for_function("localStorage.mock==='[]'")
            page.reload()
            assert page.locator('li').count()==0
            print('xhs mock storage and window OK')
        assert not errors,errors
        rows.append(f'<h2>{width} × {height} · DPR {dpr}</h2><div>'+''.join(
            f'<a href="{f}"><img src="{f}"></a>' for f in (feed,saved,red))+'</div>')
        ctx.close()
        print(width,height,dpr,'feed, detail, return, cold, saved, cleared, custom OK')
    version = browser.version
    browser.close()
links = []
for r,entry,label in [(dy,mock,'抖音 Canvas · 模拟宿主'),(xhs,web,'小红书 H5 · 本地存储')]:
    t = r['target']
    links.append(f'<section><h2>{label}</h2><a href="{entry.relative_to(out).as_posix()}">打开试用</a> · '
                 f'<a href="{t}/package.zip">候选 ZIP</a> · <a href="{t}/report.json">报告</a>'
                 f'<p>{r["bytes"]} B · {r["artifactDigest"]}</p></section>')
(out/'index.html').write_text(f"""<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>出行清单 · 双端复核</title><style>body{{max-width:1180px;margin:36px auto;background:#f6f5ee;color:#183d36;
font:16px/1.6 system-ui;padding:12px}}div{{display:flex;gap:12px}}section,div a{{flex:1;min-width:0}}
section{{background:white;padding:14px}}img{{width:100%}}a{{color:#15594d}}p{{overflow-wrap:anywhere}}
@media(max-width:600px){{div{{display:block}}}}</style><h1>出行清单 · {dy['version']}</h1>
<p>离线 Chromium {version}。抖音分类点选，浏览器后退返回 Feed。小红书保留自定义输入。两端均可快捷添加雨伞。
试用在浏览器本地存储，模拟宿主不在包内。未做官方转换、真机或上传。</p><p>源码 {dy['sourceDigest']}</p>
<div>{''.join(links)}</div><h2>刷新后保留 1 / 2 · <a href="empty-390.png">清空后</a></h2>
<p>从左至右为 Feed、抖音详情、小红书。点击查看原图。</p>{''.join(rows)}""",encoding='utf8')
print(version,rid)
