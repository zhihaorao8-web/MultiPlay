"""Offline only. Render the two source trees with a fake host, never the official SDK."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
from zipfile import ZipFile
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = Path(tempfile.mkdtemp(prefix='phase11b-', dir=root/'.local'))
old, new = [root/'samples'/s for s in ('travel-canvas-v2', 'travel-mobile')]
sha = lambda b: hashlib.sha256(b).hexdigest()
files = lambda d: {p.relative_to(d).as_posix():sha(p.read_bytes()) for p in d.rglob('*') if p.is_file()}
a,b = files(old),files(new)
assert a.keys()==b.keys() and [k for k in a if a[k]!=b[k]]==['src/douyin/main.js']
run = root/'.local/phase10-integrated/MultiPlay/artifacts/travel-next/runs/af9c9716a1164fb5a8043e42a41c04ec'
web = out/'xhs'
package = run/'xhs/package.zip'
assert sha(package.read_bytes())=='052078bf8f6d6351c6fb485319cdb190d1ed5258f117e1e743236a3fa3628c38'
with ZipFile(package) as z:
    assert set(z.namelist())=={'index.html','app/list.js','src/xhs/boot.js','src/xhs/view.js','src/xhs/style.css'}
    for name in z.namelist():
        if name!='index.html':
            assert sha(z.read(name))==b[name]
    z.extractall(web)
summary = dict(before=a['src/douyin/main.js'],after=b['src/douyin/main.js'],xhs=sha(package.read_bytes()),runs=[])
probe = """
const proto=CanvasRenderingContext2D.prototype, paint=proto.fillText, clear=proto.fillRect;
proto.fillRect=function(...args){if(!args[0]&&!args[1])window.labels=[];return clear.apply(this,args)};
proto.fillText=function(t,x,y,...rest){labels.push([t,x,y]);return paint.call(this,t,x,y,...rest)};
"""
def find(label):
    page.wait_for_function('s=>window.labels?.some(t=>t[0]===s)',arg=label)
    return page.evaluate('s=>labels.find(t=>t[0]===s).slice(1)',label)

def tap(label):
    page.touchscreen.tap(*find(label))

def snap(name):
    f=out/(name+'.png')
    page.screenshot(path=f)
    return [f.name,sha(f.read_bytes())]

def prepare(src,tag):
    d=out/tag
    shutil.copytree(src/'src/douyin',d)
    shutil.copytree(src/'app',d/'app')
    mock=(root/'scripts/canvas-mock.js').read_bytes()
    (d/'canvas-mock.js').write_bytes(mock.replace(b'top:36',b'top:18').replace(
        b'[{left:innerWidth-60,top:0,right:innerWidth,bottom:48}]',b'[]'))
    module='data:text/javascript;base64,'+base64.b64encode((d/'scenes/detail.js').read_bytes()).decode()
    main=d/'main.js'
    main.write_bytes(main.read_bytes().replace(b"'./scenes/detail.js'",json.dumps(module).encode()))
    html=d/'index.html'
    html.write_bytes(html.read_bytes().replace(b'douyin-interact-bridge-sdk.js',b'canvas-mock.js')
                     .replace(b'type="module"',b'defer'))
    return html.as_uri()

pages=[prepare(old,'before'),prepare(new,'after')]
with sync_playwright() as pw:
    browser=pw.chromium.launch(args=['--disable-background-networking','--disable-component-update','--no-proxy-server',
                                     '--host-resolver-rules=MAP * ~NOTFOUND'])
    summary['browser']=browser.version
    for width,height,dpr in [(390,844,1),(390,844,2),(320,460,2),(844,390,2)]:
        for fixed,url in enumerate(pages):
            ctx=browser.new_context(offline=True,has_touch=True,device_scale_factor=dpr,
                                    viewport=dict(width=width,height=height),service_workers='block')
            errors=[]
            ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('file:','data:')) else r.abort())
            page=ctx.new_page()
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_default_timeout(4000)
            page.add_init_script(probe)
            page.goto(url)
            tap('打开清单')
            tap('＋ 雨伞')
            tap('雨伞')
            find('已装好 1 / 1')
            page.go_back()
            tap('打开清单')
            find('已装好 1 / 1')
            # Re-entry injects an unreported host overlay which intercepts actual touch events.
            page.evaluate("""()=>{
              const badge=document.createElement('div');
              badge.style.cssText='position:fixed;left:12px;top:54px;width:136px;height:'+
                (innerWidth===320?52:34)+'px;background:#355563;color:white;border-radius:18px;display:flex;align-items:center';
              badge.textContent='　●　模拟头像';
              badge.ontouchstart=()=>window.intercepted=true;
              document.body.append(badge)
            }""")
            title=find('出行清单')
            pos=find('随身')
            shot=snap(f'{width}-{dpr}-{fixed}')
            if fixed:
                assert title[1]-16>106 or title[0]>148
                assert pos[1]-22>106 or pos[0]>148
            elif width==390:
                assert title[0]<148 and 54<=title[1]<=88
            tap('衣物')
            find('外套')
            tap('随身')
            blocked=bool(page.evaluate('window.intercepted'))
            assert blocked==(width==320 and not fixed),(pos,blocked)
            if not blocked:
                tap('证件')
                find('已装好 1 / 2')
                page.wait_for_function("JSON.parse(localStorage.getItem('offline-travel-v12')||'[]').length===2")
                page.reload()
                find('已装好 1 / 2')
            page.goto((web/'index.html').as_uri())
            page.get_by_role('textbox').fill('手帐')
            page.get_by_text('添加',exact=True).tap()
            page.locator('#rain').tap()
            page.get_by_text('手帐',exact=True).tap()
            page.reload()
            page.get_by_text('已装好 1 / 2',exact=True).wait_for()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            red=snap(f'xhs-{width}-{dpr}-{fixed}')
            assert not errors,errors
            summary['runs'].append(dict(width=width,dpr=dpr,fixed=fixed,title=title,touch=pos,
                                        intercepted=blocked,douyin=shot,xhs=red))
            ctx.close()
    browser.close()
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf8')
print(out.name,summary['before'],summary['after'],len(summary['runs']))
