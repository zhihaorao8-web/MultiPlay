"""Phase 10 evidence for the trusted independent sample, never an arbitrary registered project."""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT/'.local/phase10'
HOME = BASE/'MultiPlay'
assert HOME.resolve()==HOME
env = dict(os.environ,LOCALAPPDATA=str(BASE),MULTIPLAY_OFFICIAL_BUILD='',MULTIPLAY_DOUYIN_LOCAL='')


def cli(op,*args):
    result = subprocess.run(['node','dist/cli.js',op,'--project','travel-dual',*args,'--json'],
                            capture_output=True,cwd=ROOT,env=env,timeout=60)
    report = json.loads(result.stdout)
    assert report['status']=='ok', report
    return report['results']


mock = {
    'douyin':"""window.dy={
      onLifecycleChange(cb) {window.scene=scene=>cb({scene,visible:true}); scene('feed')},
      deferFeedReady(){return ()=>{}},enterDetail(){scene('detail')},
      watchSafeArea(cb){cb({safeArea:{top:56}})},
      loadArchive(){return {ok:true,exist:!!localStorage.mock,archive:localStorage.mock}},
      saveArchive(value){localStorage.mock=value;return {ok:true}}
    }""",
    'xhs':"""window.xhs={launchOptions:{miniToolEnv:{buildVersion:9500000}},miniTool:{
      getWindowInfo(){return {errMsg:'getWindowInfo:ok',safeArea:{top:28},menuButtons:{menu:{bottom:72}}}},
      getStorage(){return {errMsg:'getStorage:ok',data:localStorage.mock||null}},
      setStorage({data}){localStorage.mock=data;return {errMsg:'setStorage:ok'}}
    }}"""
}


def enter():
    if target=='douyin':
        page.get_by_text('打开清单').tap()
    page.locator('main:not([inert]) #rain').wait_for()


def reload():
    page.reload()
    enter()


def capture(name):
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert page.evaluate("""Array.from(document.querySelectorAll('button,label')).every(e=>{
      const r=e.getBoundingClientRect();return !r.width || (r.width>=44 && r.height>=44 && r.right<=innerWidth)
    })""")
    image = f'{target}-{width}-{name}.png'
    page.screenshot(path=out/image,full_page=True)
    return image


built = cli('build')
rid = built[0]['runId']
assert cli('check','--run',rid)==built
preview = cli('preview','--run',rid)
out = HOME/'artifacts/travel-dual/runs'/rid
cards = []
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for result in preview:
        target = result['target']
        entry = HOME/result['evidence']['ref']
        assert entry.resolve().is_relative_to(out/target)
        cards.append(f'<section><h2>{target} · {result["kind"]}</h2>'
                     f'<a href="{target}/package.zip">离线包</a> · <a href="{target}/report.json">报告</a> · '
                     f'<a href="{entry.relative_to(out).as_posix()}">试用</a><p>{result["artifactDigest"]}</p>')
        for width,height,dpr in [(320,640,1),(390,844,2),(844,390,2)]:
            ctx = browser.new_context(viewport=dict(width=width,height=height),device_scale_factor=dpr,
                                      offline=True,has_touch=True)
            page = ctx.new_page()
            page.set_default_timeout(5000)
            errors = []
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(entry.as_uri())
            if target=='douyin' and width==390:
                capture('feed')
            enter()
            for name in ['  ','证件','充电线']:
                page.get_by_role('textbox').fill(name)
                page.get_by_text('添加',exact=True).tap()
            page.locator('#rain').tap()
            assert page.locator('#rain').is_disabled()
            page.get_by_text('证件',exact=True).tap()
            page.get_by_role('button',name='删除充电线').tap()
            reload()
            assert page.locator('#count').inner_text()=='已装好 1 / 2'
            assert page.get_by_text('雨伞',exact=True).count()==1
            image = capture('saved')
            cards.append(f'<figure><figcaption>{width} × {height} · DPR {dpr} · 刷新后</figcaption>'
                         f'<a href="{image}"><img src="{image}"></a></figure>')
            page.locator('#clear').tap()
            reload()
            assert page.locator('li').count()==0 and page.locator('#clear').is_disabled()
            if width==390:
                empty = capture('empty')
                cards.append(f'<a href="{empty}">清空并刷新</a>')
            key = 'travel-dual.v1.'+('dy' if target=='douyin' else 'xhs')
            page.evaluate("key=>localStorage.setItem(key,'bad')",key)
            reload()
            page.locator('#rain').tap()
            assert page.evaluate('key=>localStorage.getItem(key)',key)=='bad'
            assert '仅在当前页面' in page.locator('[role=status]').inner_text()
            assert not errors, errors
            ctx.close()
            print(target,width,height,'touch, reload 1/2, clear 0/0, corrupt save protected')
        cards.append('</section>')
        ctx = browser.new_context(viewport=dict(width=390,height=844),has_touch=True,offline=True)
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.add_init_script(mock[target])
        page.goto(entry.as_uri())
        enter()
        page.locator('#rain').tap()
        page.wait_for_function("localStorage.mock && JSON.parse(localStorage.mock).length===1")
        if target=='douyin':
            page.evaluate("scene('feed')")
            enter()
        reload()
        assert page.locator('li').count()==1
        page.locator('#clear').tap()
        page.wait_for_function("localStorage.mock==='[]'")
        reload()
        assert page.locator('li').count()==0
        ctx.close()
        print(target,'mock storage restored and cleared')
    version = browser.version
    browser.close()
(out/'index.html').write_text(f"""<!doctype html><meta charset="utf-8"><title>出行清单 · 版本复核</title>
<style>body{{max-width:1120px;margin:32px auto;background:#f6f5ee;color:#183d36;font:16px/1.6 system-ui;padding:12px}}
main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:24px}}
section{{padding:16px;background:white;min-width:0}}p{{overflow-wrap:anywhere}}figure{{margin:20px 0}}img{{max-width:100%;max-height:520px}}
a{{color:#15594d}}</style><h1>出行清单 · {built[0]['version']}</h1>
<p>离线 Chromium {version} · 本地保存，模拟 SDK 另测。未做官方转换、真机或上传。点击截图查看原图。</p>
<p>源码 {built[0]['sourceDigest']}</p><a href="douyin-390-feed.png">抖音 Feed 入口</a>
<main>{''.join(cards)}</main>""",encoding='utf8')
print(version,rid)
