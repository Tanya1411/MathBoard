from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width,height in [(1280,800),(390,844)]:
        pg=b.new_page(viewport={'width':width,'height':height},has_touch=width<700,is_mobile=width<700)
        errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(800)
        for mode in ['grid','coord','numline','lines']:
            result=pg.evaluate('''mode=>{const s=document.getElementById('bg'), c=document.getElementById('c');s.value=mode;s.dispatchEvent(new Event('change'));const render=()=>s.dispatchEvent(new Event('change'));window.mb139.cacheEnabled(false);render();const a=c.toDataURL();window.mb139.cacheEnabled(true);render();const before=window.mb139.stats();for(let i=0;i<5;i++)render();const after=window.mb139.stats();return {equal:a===c.toDataURL(),hits:after.hits-before.hits,bytes:after.bytes};}''',mode)
            assert result['equal'] and result['hits']==5,(width,mode,result)
            print('PASS identical canvas pixels + five cache hits',width,mode,result,flush=True)
        result=pg.evaluate('''()=>{const s=document.getElementById('bg'),c=document.getElementById('c');s.value='coord';s.dispatchEvent(new Event('change'));const before=c.toDataURL(),stats=window.mb139.stats();for(const [id,value] of [['sx','2'],['sy','3']]){const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('change'));}const after=c.toDataURL(),misses=window.mb139.stats().misses-stats.misses;window.mb139.cacheEnabled(false);const equal=after===c.toDataURL();window.mb139.cacheEnabled(true);return {changed:before!==after,misses,equal};}''')
        assert result['changed'] and result['misses']>=2 and result['equal'],result
        print('PASS cache invalidation on axis step change',width,result,flush=True)
        assert not errors,errors
        pg.close()
    b.close()
