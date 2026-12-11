from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1280,800),(390,844)]:
  pg=b.new_page(viewport={'width':w,'height':h},has_touch=w<700,is_mobile=w<700,accept_downloads=True)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('dialog',lambda d:d.accept());pg.set_default_timeout(5000)
  pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(3500)
  result=pg.evaluate('''()=>{let m=window.mb333Lab.model,eq=(a,b)=>{if(Math.abs(a-b)>1e-9)throw Error(a+' != '+b)},n=0;for(const [k,v,P,S] of [['rect',[4,3],14,12],['sq',[4],16,16],['rhomb',[4,30],16,8],['rhomb',[4,90],16,16],['par',[5,3,30],16,7.5],['rtri',[3,4],12,6],['circle',[3],6*Math.PI,9*Math.PI]]){let a=m(k,v);eq(a.metrics[0].value,P);eq(a.metrics[1].value,S);n+=2;}let c=m('circle',[6]);eq(c.metrics[0].value/(m('circle',[3]).metrics[0].value),2);eq(c.metrics[1].value/(m('circle',[3]).metrics[1].value),4);n+=2;let t=m('rtri',[3,4]);eq(t.metrics[3].value,t.metrics[4].value);n++;for(const [k,v] of [['circle',[0]],['rhomb',[4,180]],['rect',[4,Infinity]],['sq',[21]],['rect',[4]],['bad',[1]]]){let bad=false;try{m(k,v)}catch{bad=true}if(!bad)throw Error('accepted invalid');n++}return n}''')
  snap=pg.evaluate('window.mb78CloudBoard.snapshot()')
  pg.locator('#mb333-author').evaluate('e=>e.click()');d=pg.locator('#mb328-task');assert d.evaluate('e=>e.open')
  d.get_by_label('Модель',exact=True).select_option('circle');d.get_by_label('Моя гіпотеза',exact=True).fill('Довжина зростає вдвічі.');d.get_by_role('button',name='Зафіксувати вимірювання').click();d.get_by_label('Радіус r, см',exact=True).fill('6');d.get_by_role('button',name='Зафіксувати вимірювання').click();assert d.locator('tbody tr').count()==2
  d.get_by_label('Радіус r, см',exact=True).fill('0');assert d.get_by_role('button',name='Зафіксувати вимірювання').is_disabled();d.get_by_label('Радіус r, см',exact=True).fill('6');d.get_by_label('Що вдалося встановити?',exact=True).fill('Площа зростає вчетверо.')
  with pg.expect_download() as dl:d.get_by_role('button',name='Завантажити звіт JSON').click()
  report=json.loads(Path(dl.value.path()).read_text());assert report['observations'][0]['values']==[3] and report['observations'][1]['values']==[6] and report['conclusion']=='Площа зростає вчетверо.'
  rect=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert rect['x']>=0 and rect['right']<=w+1 and rect['overflow']<=2,rect
  d.get_by_role('button',name='Закрити ×').click();assert pg.evaluate('window.mb78CloudBoard.snapshot()')==snap
  pg.evaluate("window.mb128.setMode('student')");pg.locator('#mb333-student').evaluate('e=>e.click()');assert d.evaluate('e=>e.open');d.get_by_role('button',name='Закрити ×').click();assert not errors,errors
  print('PASS',w,h,result,'model assertions, report, invalid input, student access, unchanged lesson, viewport',flush=True);pg.close()
 b.close()
