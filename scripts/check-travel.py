"""Exercise the independent travel project in disposable offline browser contexts."""
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copytree
from playwright.sync_api import sync_playwright

source = Path(__file__).resolve().parents[1] / 'samples/travel-list'
with TemporaryDirectory() as temp, sync_playwright() as runtime:
    entry = copytree(source, Path(temp) / 'travel') / 'index.html'
    browser = runtime.chromium.launch()
    for width, height, dpr in [(320, 640, 1), (390, 844, 2)]:
        ctx = browser.new_context(viewport=dict(width=width, height=height),
                                  has_touch=True, device_scale_factor=dpr, offline=True)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(e))
        page.goto(entry.as_uri())
        for name in ('  ', '证件', '充电线'):
            page.get_by_role('textbox').fill(name)
            page.get_by_text('添加', exact=True).tap()
        assert page.locator('li').count() == 2
        page.get_by_text('证件', exact=True).tap()
        page.reload()
        assert page.locator('#count').inner_text() == '已装好 1 / 2'
        page.get_by_role('button', name='删除充电线').tap()
        page.reload()
        assert page.locator('li').count() == 1 and page.get_by_role('checkbox').is_checked()
        assert page.locator('#count').inner_text() == '已装好 1 / 1'
        page.evaluate("localStorage.setItem('travel-list.v1', 'bad')")
        page.reload()
        page.get_by_role('textbox').fill('钥匙')
        page.get_by_text('添加', exact=True).tap()
        assert page.evaluate("localStorage.getItem('travel-list.v1')") == 'bad'
        assert '仅在当前页面' in page.locator('[role=status]').inner_text()
        assert not errors and page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        print(width, height, dpr, 'add, check, reload, delete, reload, corrupt save protection OK')
        ctx.close()
    browser.close()
