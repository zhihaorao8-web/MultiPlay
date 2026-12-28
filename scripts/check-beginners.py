"""Offline browser and dual builds, using only disposable copies and fictional entries."""
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
import json
import os
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def tap(page, name):
    page.get_by_role('button', name=name, exact=True).tap()


def book(page):
    tap(page, '+10 元')
    tap(page, '+0.1 元')
    tap(page, '记一笔')
    page.select_option('#kind', label='收入')
    tap(page, '+100 元')
    tap(page, '记一笔')
    page.reload()
    assert page.inner_text('#balance') == '89.90 元'
    assert '支出 · 餐饮 10.10' in page.inner_text('#summary')
    tap(page, '上月')
    assert page.inner_text('#balance') == '0.00 元'
    tap(page, '+5 元')
    tap(page, '记一笔')
    tap(page, '下月')
    page.locator('li').last.get_by_text('修改').tap()
    page.select_option('#category', label='交通')
    tap(page, '清零')
    tap(page, '+1 元')
    tap(page, '保存修改')
    page.reload()
    assert '支出 · 交通 1.00' in page.inner_text('#summary')
    assert page.inner_text('#balance') == '99.00 元'
    page.locator('li').first.get_by_text('删除').tap()
    page.reload()
    assert page.inner_text('#balance') == '-1.00 元'
    tap(page, '上月')
    assert page.inner_text('#balance') == '-5.00 元'
    assert page.locator('#save').bounding_box()['height'] >= 44


def story(page):
    frames = set()
    for button, title in [('沿堤去灯塔','玻璃房'),('把信纸放在灯前','回信落在海上'),
                          ('再寄一次','末班潮'),('问问摆渡人','无桨的船'),('把信交给摆渡人','纸船归港')]:
        tap(page, button)
        page.reload()
        assert page.inner_text('h1') == title
        frames.add(page.locator('canvas').evaluate('c => c.toDataURL()'))
    assert len(frames) == 5


def exercise(browser, name, target, entry):
    for width,height,dpr in [(320,640,1),(390,844,2)]:
        context = browser.new_context(offline=True, has_touch=True, device_scale_factor=dpr,
                                      viewport=dict(width=width,height=height))
        page = context.new_page()
        page.set_default_timeout(3500)
        errors = []
        page.on('pageerror',lambda error: errors.append(error))
        page.goto(entry.as_uri())
        assert page.evaluate('document.documentElement.dataset.target') == target
        (book if name == 'pocket' else story)(page)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        key = name+'.v1.'+target
        assert page.evaluate('k => !!localStorage.getItem(k)',key)
        page.evaluate("k => localStorage.setItem(k,'bad')",key)
        page.reload()
        if name == 'pocket':
            tap(page, '+5 元')
            tap(page, '记一笔')
        else:
            tap(page, '问问摆渡人')
        assert page.evaluate('k => localStorage.getItem(k)',key) == 'bad'
        assert '仅在当前页面' in page.inner_text('[role=status]') and not errors, errors
        context.close()
        print(name,target,width,height,dpr,'interaction, reload and corrupt save OK')


def run(base, browser, name):
    work = copytree(ROOT/'samples'/name,base/name)
    env = {k:v for k,v in os.environ.items() if k.upper() in
           ('PATH','PATHEXT','TEMP','TMP','SYSTEMROOT','COMSPEC','WINDIR')}
    env.update(LOCALAPPDATA=str(base),APPDATA=str(base),USERPROFILE=str(base),MULTIPLAY_REGISTRY_BASE=str(base))

    def cli(*args):
        p = subprocess.run(['node','dist/cli.js',*args,'--project',name,'--json'], cwd=ROOT,
                           env=env,capture_output=True,timeout=60)
        report = json.loads(p.stdout)
        if args == ('project','status'):
            assert report['status']=='partial' and not report['data']['issues']
            assert all(t['issues']==['MISSING_BINDING'] for t in report['data']['platforms'])
        else:
            assert report['status']=='ok',report
        return report

    css = work/'app/style.css'
    final = css.read_bytes()
    if name == 'pocket':
        css.write_bytes(final+b'\nnav,section,#category{display:none}\nbutton{min-height:28px}\n')
        context = browser.new_context(offline=True,has_touch=True,viewport=dict(width=320,height=640))
        page = context.new_page()
        page.goto((work/'index.html').as_uri())
        assert not page.is_visible('#category')
        tap(page,'+10 元')
        tap(page,'记一笔')
        assert page.inner_text('li').startswith('支出 · 餐饮 10.00')
    cli('project','register','--name',name,'--path',str(work),'--version','1.0.0')
    if name == 'pocket':
        for version,style in [('1.1.0',b'button{min-height:28px}'),('1.1.1',b'')]:
            css.write_bytes(final+style)
            page.reload()
            assert page.is_visible('#category') and page.inner_text('#balance')=='-10.00 元'
            assert (page.locator('#save').bounding_box()['height'] >= 44) == (version=='1.1.1')
            args = ('project','update','--version',version)
            review = cli(*args)['data']
            assert review['state']=='review' and review['diff']['changed']==1
            cli(*args,'--expected-digest',review['sourceDigest'])
        context.close()
        versions = cli('project','status')['data']['versions']
        assert [v['version'] for v in versions] == ['1.1.1','1.1.0','1.0.0']
        assert len({v['digest'] for v in versions}) == 3
    built = cli('build')['results']
    assert len(built)==2 and all(r['uploadable'] is False for r in built)
    assert built[0]['artifactDigest'] != built[1]['artifactDigest']
    run_id = built[0]['runId']
    assert cli('check','--run',run_id)['results'] == built
    for item in cli('preview','--run',run_id)['results']:
        exercise(browser,name,item['target'],base/'MultiPlay'/item['evidence']['ref'])


if __name__=='__main__':
    with TemporaryDirectory(prefix='新手 练习 ') as folder, sync_playwright() as runtime:
        browser = runtime.chromium.launch()
        for sample in ['pocket','tide']:
            run(Path(folder),browser,sample)
        browser.close()
