from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1280,800),(390,844)]:
  pg=b.new_page(viewport={'width':w,'height':h},has_touch=w<700,is_mobile=w<700,accept_downloads=True)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.set_default_timeout(5000)
  pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(3500)
  n=pg.evaluate('''()=>{const {model:m,segments:s}=window.mb334Functions;let n=0;const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify(a)+' != '+JSON.stringify(b));n++};let q=m('quadratic',[2,3,-8]);eq(q.f(3),-8);eq(q.roots,[1,5]);eq(q.range,'[−8; +∞)'.replace('−','-'));eq(q.inc,'[3; +∞)');q=m('quadratic',[-1,0,4]);eq(q.roots,[-2,2]);eq(q.dec,'[0; +∞)');eq(m('quadratic',[1,0,1]).roots,[]);eq(m('quadratic',[1,2,0]).roots,[2]);let l=m('linear',[2,-4]);eq(l.f(2),0);eq(l.roots,[2]);eq(m('linear',[0,0]).allRoots,true);eq(m('linear',[0,2]).roots,[]);eq(m('linear',[-2,1]).dec,'ℝ');let a=m('absolute',[-2,1,4]);eq(a.roots,[-1,3]);eq(a.f(1),4);eq(a.inc,'(−∞; 1]');let r=m('reciprocal',[2,1,-1]);eq(r.f(1),null);eq(r.f(3),0);eq(r.roots,[3]);eq(r.domain,'ℝ ∖ {1}');eq(s(r,-5,5).length,2);eq(s(r,-5,5).every(p=>p.every(x=>x.x<1)||p.every(x=>x.x>1)),true);eq(m('reciprocal',[1,0,0]).roots,[]);let t=m('root',[2,3,-4]);eq(t.f(2),null);eq(t.f(3),-4);eq(t.roots,[7]);eq(t.domain,'[3; +∞)');eq(s(t,-5,5)[0][0].x,3);eq(s(t,-5,2),[]);eq(m('root',[-2,3,-4]).roots,[]);for(const [k,v] of [['quadratic',[0,0,0]],['linear',[NaN,0]],['linear',[11,0]],['root',[1]],['bad',[1]],['root',[0,1,1]],['linear',[.00001,0]],['quadratic',[1,0.12345,0]]]){let bad=false;try{m(k,v)}catch{bad=true}eq(bad,true)}return n}''')
  snap=pg.evaluate('window.mb78CloudBoard.snapshot()');pg.locator('#mb334-author').evaluate('e=>e.click()');d=pg.locator('#mb328-task');assert d.evaluate('e=>e.open')
  d.get_by_role('button',name='Зафіксувати графік для порівняння').click();d.get_by_label('Коефіцієнт h',exact=True).fill('2');d.get_by_label('Коефіцієнт k',exact=True).fill('-4');d.get_by_label('Досліджуване x',exact=True).fill('2');assert d.locator('.mb334-current').inner_text()=='2\t-4\t4',d.locator('.mb334-current').inner_text()
  d.get_by_label('Сім’я функцій',exact=True).select_option('reciprocal');d.get_by_label('Коефіцієнт h',exact=True).fill('2');assert 'Не визначено' in d.locator('.mb334-current').inner_text();assert d.locator('tbody tr').count()==7
  d.get_by_label('Коефіцієнт a',exact=True).fill('0');assert d.get_by_role('button',name='Завантажити звіт JSON').is_disabled();d.get_by_label('Коефіцієнт a',exact=True).fill('2');d.get_by_label('Крок таблиці',exact=True).fill('0');assert d.get_by_role('button',name='Завантажити звіт JSON').is_disabled();d.get_by_label('Крок таблиці',exact=True).fill('1');d.get_by_label('Мій висновок',exact=True).fill('У точці x = 2 функція не визначена.')
  with pg.expect_download() as dl:d.get_by_role('button',name='Завантажити звіт JSON').click()
  report=json.loads(Path(dl.value.path()).read_text());assert report['table'][3]=={'x':2,'y':None,'reference':4};assert report['function']['kind']=='reciprocal' and report['reference']['kind']=='quadratic'
  rect=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert rect['x']>=0 and rect['right']<=w+1 and rect['overflow']<=2,rect
  d.get_by_role('button',name='Закрити ×').click();assert pg.evaluate('window.mb78CloudBoard.snapshot()')==snap
  pg.evaluate("window.mb128.setMode('student')");pg.locator('#mb334-student').evaluate('e=>e.click()');assert d.evaluate('e=>e.open');d.get_by_role('button',name='Закрити ×').click();assert not errors,errors
  print('PASS',w,h,n,'math assertions, comparison, table, export, invalid values, student access, unchanged lesson, viewport',flush=True);pg.close()
 b.close()
