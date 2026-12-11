from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width,height in [(1280,800),(390,844)]:
        pg=b.new_page(viewport={'width':width,'height':height},has_touch=width<700,is_mobile=width<700)
        errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded')
        pg.wait_for_timeout(800)
        assert pg.evaluate('!!window.mb78CloudBoard && !!window.mb325Projects')
        pg.locator('#mb953-open').evaluate('e=>e.click()')
        assert pg.locator('#mb953-editor').evaluate('e=>e.open')
        pg.locator('#mb953-editor [data-u="preview"]').evaluate('e=>e.click()')
        assert pg.locator('body').evaluate("e=>e.classList.contains('lesson-presenting')")
        pg.locator('#mb323-show').evaluate('e=>e.click()')
        assert pg.locator('#mb323-present').evaluate('e=>e.open')
        pg.locator('#mb323-present [data-p="close"]').evaluate('e=>e.click()')
        pg.locator('#lesson-present-close').evaluate('e=>e.click()')
        assert not pg.locator('body').evaluate("e=>e.classList.contains('lesson-presenting')")
        pg.evaluate('window.mb325Projects.open()');d=pg.locator('#mb325-projects');assert d.evaluate('e=>e.open')
        r=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert r['x']>=0 and r['right']<=width+1 and r['overflow']<=2,r
        d.locator('[data-close]').click();pg.wait_for_timeout(300);assert not errors,errors
        pg.close();print('PASS startup, presentation, project dialog layout',width,height,flush=True)
    b.close()
