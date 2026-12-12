"""Layout checks. Uses Chromium with inline HTML; no real cloud authentication."""
from pathlib import Path
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
import os,re
root=Path(__file__).resolve().parent
board=(root/'board.html').read_text()
soup=BeautifulSoup(board,'html.parser')
styles='\n'.join(str(s) for s in soup.find_all('style'))
# Exact production dialog markup; unhide sections and add mock cards for overflow tests.
def markup(source,start):
    return source.split(start,1)[1].split('`;',1)[0]
rooms=markup((root/'rooms.js').read_text(),"dialog.innerHTML=`")
drive=markup((root/'google-drive.js').read_text(),"dialog.innerHTML=`")
templates=markup(board,"d.id='mb322-templates';d.innerHTML=`")
presentation=markup(board,"mb323Dialog.innerHTML=`")
fixtures={'mb310-rooms':rooms,'mb78-google':drive,'mb322-templates':templates,'mb323-present':presentation}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    for width,height in [(320,640),(390,844),(844,390),(768,1024)]:
        pg=b.new_page(viewport={'width':width,'height':height},has_touch=True,is_mobile=True)
        for id,html in fixtures.items():
            pg.set_content('<meta name="viewport" content="width=device-width, initial-scale=1">'+styles+f'<dialog id="{id}">{html}</dialog>')
            d=pg.locator('#'+id)
            d.evaluate('''d=>{for(const n of d.querySelectorAll('[data-tasks],[data-active],[data-feedback],[data-owner],[data-sync-tools]'))n.hidden=false;for(const n of d.querySelectorAll('details'))n.open=true;for(const host of d.querySelectorAll('.mb318-cards,.mb321-feedback-list,.mb323-list,.mb78-list,[data-local]'))for(let i=0;i<24;i++){let el=document.createElement('p');el.textContent='Демонстраційний запис '+i+' — перевірка довгої назви та перенесення рядка';host.append(el)}d.showModal()}''')
            res=d.evaluate('''d=>{const h=d.querySelector('header');const close=h.querySelector('button');const r=d.getBoundingClientRect();d.scrollTop=10000;const hr=h.getBoundingClientRect();return {x:r.x,right:r.right,h:r.height,overflow:d.scrollWidth-d.clientWidth,close:close.getBoundingClientRect().height,sticky:hr.top>=r.top-3&&hr.top<r.top+25,scroll:d.scrollTop,inner:[...d.querySelectorAll('.mb318-cards,.mb321-feedback-list,.mb323-list,.mb78-list')].map(e=>getComputedStyle(e).overflowY)}}''')
            assert res['x']>=0 and res['right']<=width+1 and res['h']<=height, (id,width,res)
            assert res['overflow']<=2 and res['close']>=44 and res['sticky'] and res['scroll']>0,(id,width,res)
            assert all(x=='visible' for x in res['inner']), (id,width,res)
        pg.close()
        print('PASS dialog layout',width,height,flush=True)
    for width,height in [(320,640),(390,844),(844,390)]:
        pg=b.new_page(viewport={'width':width,'height':height},has_touch=True,is_mobile=True)
        pg.set_content(board,wait_until='domcontentloaded',timeout=20000)
        pg.locator('#mb1708-toolbar [data-menu]').click(timeout=5000)
        pg.locator('#mb324-panel-jump').wait_for(state='visible',timeout=5000)
        pg.locator('#mb324-panel-jump').click(timeout=5000)
        res=pg.evaluate('''()=>{const d=document.querySelector('#mb1708-drawer'),w=document.querySelector('#wrap');return {buttons:[...document.querySelectorAll('#mb1708-toolbar button')].map(b=>[b.offsetWidth,b.offsetHeight]),drawer:d.getBoundingClientRect().bottom,canvas:w.getBoundingClientRect().top,scroll:d.scrollTop,width:document.body.scrollWidth}}''')
        assert all(x>=44 and y>=44 for x,y in res['buttons']),res
        assert res['drawer']<=res['canvas']+1 and res['width']<=width+1,res
        assert res['scroll']>0,res
        pg.locator('#mb1708-toolbar [data-menu]').click(timeout=5000)
        assert not pg.locator('body').evaluate("b=>b.classList.contains('mb1708-open')")
        pg.close()
        print('PASS board quick toolbar and drawer',width,height,flush=True)
    b.close()
