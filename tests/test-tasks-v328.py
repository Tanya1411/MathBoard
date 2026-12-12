from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1280,800),(390,844)]:
  pg=b.new_page(viewport={'width':w,'height':h},has_touch=w<700,is_mobile=w<700)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('dialog',lambda d:d.accept())
  pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(3500)
  pg.evaluate('''()=>{const b=window.mb78CloudBoard;const raw=JSON.parse(b.snapshot());raw.pages=[[{type:'line',_id:1,a:{x:40,y:40},b:{x:180,y:40},color:'#172033',size:2}]];raw.pi=0;raw.lessonV4.pages=[{title:'Тест',notes:''}];if(!b.load(JSON.stringify(raw)))throw Error('load failed');}''')
  assert pg.locator('#mb328-author').count()==1;pg.locator('#mb328-author').evaluate('e=>e.click()');d=pg.locator('#mb328-task');assert d.evaluate('e=>e.open')
  d.get_by_label('Назва завдання').fill('Перпендикуляр');d.get_by_label('Тема',exact=True).fill('Прямі');d.get_by_label('Умова',exact=True).fill('Побудуйте перпендикуляр до заданої прямої.');d.get_by_label('Очікуваний результат (для автора)').fill('Авторська відповідь');d.get_by_label('Тип критерію').select_option('perpendicular');d.get_by_label('Що має бути виконано').fill('Прямі перпендикулярні.');d.get_by_role('button',name='+ Додати критерій').click();d.get_by_label('Що має бути виконано').nth(1).fill('Позначено прямий кут.');
  r=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert r['x']>=0 and r['right']<=w+1 and r['overflow']<=2,r
  d.get_by_role('button',name='Зберегти завдання').click();pg.wait_for_timeout(150);assert not d.count()
  assert pg.evaluate('window.mb328Tasks.counts().given')==1
  assert pg.evaluate('window.mb328Tasks.get().criteria.length')==2
  pg.evaluate('''()=>{let b=window.mb78CloudBoard,s=b.snapshot();b.validate(s);if(!b.load(s))throw Error('reload failed');if(window.mb328Tasks.get().title!=='Перпендикуляр')throw Error('roundtrip');let x=JSON.parse(s);x.lessonV4.pages[0].mb328Task.criteria=[];let rejected=false;try{b.validate(JSON.stringify(x))}catch{rejected=true}if(!rejected)throw Error('invalid accepted')}''')
  pg.evaluate("window.mb128.setMode('student')");assert pg.locator('#mb328-student').count()==1;pg.locator('#mb328-student').evaluate('e=>e.click()');assert d.get_by_text('Побудуйте перпендикуляр до заданої прямої.').is_visible();assert not d.get_by_text('Авторська відповідь',exact=True).count();assert not d.get_by_role('button',name='Редагувати завдання').count();d.get_by_role('button',name='Перейти до побудови').click();pg.wait_for_timeout(100)
  assert pg.evaluate('''()=>{try{window.mb328Tasks.remove();return false}catch{return true}}''')
  pg.evaluate("window.mb128.setMode('teacher')");pg.evaluate('window.mb328Tasks.remove()');assert pg.evaluate('window.mb328Tasks.get()') is None;assert pg.evaluate('JSON.parse(window.mb78CloudBoard.snapshot()).pages[0].length')==1
  assert not errors,errors;pg.close();print('PASS create/edit criteria, initial objects, validation, JSON roundtrip, student view, removal preserves construction, responsive dialog',w,h,flush=True)
 b.close()
