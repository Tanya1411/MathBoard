"""Read-only smoke test for a separately published MathBoard test deployment.
Run: python browser_acceptance_v636.py https://YOUR-TEST-SITE/ --version 636
Requires Python Playwright and its Chromium browser. No real account login or room use.
"""
import argparse, json, sys
from pathlib import Path
from urllib.parse import urljoin, urlparse
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('base_url');p.add_argument('--version',default='636');p.add_argument('--out',default='browser-results-v636');p.add_argument('--headed',action='store_true')
a=p.parse_args();base=a.base_url.rstrip('/')+'/';out=Path(a.out);out.mkdir(parents=True,exist_ok=True)
if urlparse(base).scheme not in ('http','https'):p.error('Use an HTTP(S) test deployment URL.')
results=[]
def check(name,fn):
    try:fn();results.append({'test':name,'status':'pass'})
    except Exception as e:results.append({'test':name,'status':'fail','detail':str(e)[:1800]})
def require(value,message):
    if not value:raise AssertionError(message)
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=not a.headed)
        for w,h in [(1920,1080),(1280,800),(768,1024),(390,844)]:
            tag=f'{w}x{h}';ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=w<900,is_mobile=w<500)
            pg=ctx.new_page();pg.set_default_timeout(8000);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
            def landing():
                response=pg.goto(base,wait_until='domcontentloaded',timeout=25000)
                require(response is not None and response.ok,'Landing HTTP error');pg.locator('#fn-svg').wait_for(state='attached')
                require(pg.locator('body').inner_text().find(f'сайт v{a.version} / дошка v{a.version}')>=0,'Version mismatch')
                pg.screenshot(path=str(out/f'{tag}-landing.png'))
            check(tag+' landing',landing)
            def board():
                response=pg.goto(urljoin(base,'board'),wait_until='domcontentloaded',timeout=25000)
                require(response is not None and response.ok,'Board HTTP error')
                require(pg.title()==f'MathBoard — математична дошка v{a.version}','Board title mismatch')
                pg.locator('#c').wait_for(state='visible');pg.wait_for_function('typeof window.mb78CloudBoard?.snapshot === "function"')
                data=pg.evaluate('JSON.parse(window.mb78CloudBoard.snapshot())')
                require(isinstance(data.get('pages'),list) and len(data['pages'])>0,'Lesson pages missing')
                size=pg.locator('#c').bounding_box();require(size and size['width']>0 and size['height']>0,'Empty canvas')
                pg.screenshot(path=str(out/f'{tag}-board.png'))
            check(tag+' board startup',board)
            check(tag+' uncaught JS errors',lambda:require(not errors,repr(errors)))
            ctx.close()
        browser.close()
except Exception as e:results.append({'test':'browser environment','status':'blocked','detail':str(e)[:1800]})
(out/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(results,ensure_ascii=False,indent=2));sys.exit(0 if results and all(r['status']=='pass' for r in results) else 1)
