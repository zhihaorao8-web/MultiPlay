"""Check the secondary project in a local touch browser without hosting a service."""
from pathlib import Path
from playwright.sync_api import sync_playwright

entry = Path(__file__).resolve().parents[1]/'templates/packing-list/index.html'
with sync_playwright() as runtime:
    browser = runtime.chromium.launch()
    for width, height, dpr in [(320,640,1),(390,844,2)]:
        context = browser.new_context(viewport={'width':width,'height':height},
                                      has_touch=True,device_scale_factor=dpr,offline=True)
        page = context.new_page()
        errors=[]
        page.on('pageerror',lambda e: errors.append(e))
        page.goto(entry.as_uri())
        count = page.locator('#count')
        assert count.inner_text()=='0 / 5'
        for i, item in enumerate(page.locator('label').all()):
            item.tap()
            assert count.inner_text()==f'{i+1} / 5'
        assert page.locator('#tip').inner_text()=='准备好了，出发吧！'
        page.locator('button').tap()
        assert count.inner_text()=='0 / 5' and page.locator('button').is_disabled()
        assert not errors and page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        print(width,height,dpr,'touch, completion, reset and width OK')
        context.close()
    browser.close()
