from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1280,800),(390,844)]:
  pg=b.new_page(viewport={'width':w,'height':h},has_touch=w<700,is_mobile=w<700)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('dialog',lambda d:d.accept());pg.set_default_timeout(5000)
  pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(3500)
  pg.evaluate('''()=>{let b=window.mb78CloudBoard,raw=JSON.parse(b.snapshot());raw.pages=[[{type:'line',_id:1,a:{x:40,y:40},b:{x:180,y:40},color:'#172033',size:2}]];raw.pi=0;raw.lessonV4.pages=[{title:'Тест',notes:''}];if(!b.load(JSON.stringify(raw)))throw Error('fixture');let t=window.mb328Tasks,h=window.mb330Hints;const v={version:1,title:'Висота',grade:'7',topic:'Трикутник',condition:'Побудуйте висоту.',expected:'Приватний авторський результат',criteria:[{kind:'perpendicular',description:'Перпендикулярність'},{kind:'manual',description:'Пояснення'}]};for(const k of ['manual','parallel','perpendicular','equal','point','angle','coordinate']){let a=h.steps({kind:k});if(a.length!==3||a.some(x=>!x))throw Error(k);a[0]='mutated';if(h.steps({kind:k})[0]==='mutated')throw Error('mutable default')};for(const bad of [[],[''],['a','b','c','d'],[123],['x'.repeat(301)],null]){let rejected=false;try{t.normalize({...v,criteria:[{...v.criteria[0],hints:bad}]})}catch{rejected=true}if(!rejected)throw Error('accepted invalid hints')};t.save(v);if(t.get().criteria[0].hints!==undefined)throw Error('legacy data modified')}''')
  pg.locator('#mb328-author').evaluate('e=>e.click()');d=pg.locator('#mb328-task');assert d.evaluate('e=>e.open')
  d.locator('summary').filter(has_text='Власні покрокові підказки').first.click();d.get_by_label('Авторська підказка 1',exact=True).first.fill('Знайдіть потрібну сторону.');d.get_by_label('Авторська підказка 2',exact=True).first.fill('Виберіть косинець.');d.get_by_role('button',name='Зберегти завдання').click();pg.wait_for_timeout(200)
  pg.evaluate('''()=>{let b=window.mb78CloudBoard,s=b.snapshot();b.validate(s);if(!b.load(s))throw Error('load');let t=window.mb328Tasks.get();if(t.criteria[0].hints.join('|')!=='Знайдіть потрібну сторону.|Виберіть косинець.')throw Error('hints lost');}''')
  before=pg.evaluate('window.mb78CloudBoard.snapshot()');pg.evaluate("window.mb128.setMode('student')")
  pg.locator('#mb328-student').evaluate('e=>e.click()');assert d.evaluate('e=>e.open');assert not d.get_by_text('Приватний авторський результат',exact=True).count()
  a=d.locator('.mb330-hints').nth(0);c=d.locator('.mb330-hints').nth(1);assert a.locator('li').count()==0 and c.locator('li').count()==0
  a.get_by_role('button',name='Показати підказку 1').click();assert a.locator('li').all_text_contents()==['Знайдіть потрібну сторону.'];assert c.locator('li').count()==0
  a.get_by_role('button',name='Показати підказку 2').click();assert a.locator('li').all_text_contents()==['Знайдіть потрібну сторону.','Виберіть косинець.'];assert a.get_by_role('button',name='Усі підказки відкрито').is_disabled()
  a.get_by_role('button',name='Сховати підказки').click();assert a.locator('li').count()==0;assert a.get_by_role('button',name='Показати підказку 1').is_enabled()
  for n in range(1,4):c.get_by_role('button',name=f'Показати підказку {n}').click()
  assert c.locator('li').count()==3
  rect=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert rect['x']>=0 and rect['right']<=w+1 and rect['overflow']<=2,rect
  d.get_by_role('button',name='Перейти до побудови').click();pg.evaluate("window.mb128.setMode('teacher')");assert pg.evaluate('window.mb78CloudBoard.snapshot()')==before
  assert not errors,errors
  print('PASS 7 hint categories, invalid data, custom author hints, JSON, student progression, reset, independent criteria, unchanged lesson, viewport',w,h,flush=True);pg.close()
 b.close()
