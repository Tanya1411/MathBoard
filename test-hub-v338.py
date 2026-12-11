from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1280,800),(390,844)]:
  pg=b.new_page(viewport={'width':w,'height':h},has_touch=w<700,is_mobile=w<700); errors=[]; pg.on('pageerror',lambda e:errors.append(str(e))); pg.set_default_timeout(5000)
  pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(3500)
  pg.once("dialog",lambda dia:dia.accept())
  pg.evaluate('''()=>{const b=window.mb78CloudBoard,r=JSON.parse(b.snapshot());r.pi=0;r.pages=[[],[{type:'line',_id:1,a:{x:40,y:40},b:{x:140,y:40},color:'#172033',size:2}]];r.lessonV4.pages=[{title:'Теорія',notes:''},{title:'Практика',notes:'',mb328Task:{version:1,title:'Побудова',grade:'7',topic:'Геометрія',condition:'Умова',expected:'Результат',criteria:[{kind:'manual',description:'Критерій'}]}}];b.validate(JSON.stringify(r));if(!b.load(JSON.stringify(r)))throw Error('load')}''')
  pg.locator('#mb338-author').evaluate('e=>e.click()');d=pg.locator('#mb328-task');assert d.get_by_role('heading',name='Конструктор інтерактивного уроку').is_visible();assert d.locator('.mb338-summary strong').all_text_contents()==['2','1','0','0']
  d.get_by_label('Назва уроку',exact=True).fill('Геометричне дослідження');d.get_by_label('Клас / аудиторія',exact=True).select_option('7 клас');d.get_by_label('Навчальна мета',exact=True).fill('Побудувати фігуру');d.get_by_label('Назва вибраної сторінки',exact=True).fill('Вступ');d.get_by_label('Нотатки автора',exact=True).fill('Нотатка 1');d.locator('.mb338-pages button[data-index="1"]').click();d.get_by_label('Нотатки автора',exact=True).fill('Нотатка 2');d.get_by_label('Пошук сторінок',exact=True).fill('Практика');assert d.locator('.mb338-pages button').count()==1;d.get_by_role('button',name='Зберегти план').click();assert d.get_by_role('status').inner_text().startswith(('План збережено.','План оновлено в поточному уроці.'))
  s=pg.evaluate('JSON.parse(window.mb78CloudBoard.snapshot())');assert s['lessonV4']['title']=='Геометричне дослідження';assert s['lessonV4']['pages'][0]['title']=='Вступ';assert [m['notes'] for m in s['lessonV4']['pages']]==['Нотатка 1','Нотатка 2'];assert s['pi']==0
  rect=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert rect['x']>=0 and rect['right']<=w+1 and rect['overflow']<=2,rect
  d.get_by_label('Нотатки автора',exact=True).fill('незбережено');pg.once('dialog',lambda dia:dia.dismiss());d.get_by_role('button',name='Перегляд умови',exact=True).click();assert d.get_by_role('heading',name='Конструктор інтерактивного уроку').is_visible();pg.once('dialog',lambda dia:dia.accept());d.get_by_role('button',name='Перегляд умови',exact=True).click();assert d.get_by_role('heading',name='Завдання сторінки').is_visible();assert d.get_by_text('Умова',exact=True).is_visible();d.get_by_role('button',name='Закрити ×').click();pg.wait_for_timeout(100)
  assert pg.evaluate('JSON.parse(window.mb78CloudBoard.snapshot()).pi')==1
  pg.evaluate('window.mb338LessonHub.open()');d.get_by_role('button',name='+ Нова порожня сторінка').click();assert d.locator('.mb338-summary strong').all_text_contents()==['3','1','0','0'];d.get_by_role('button',name='Закрити ×').click();pg.wait_for_timeout(100)
  now=pg.evaluate('JSON.parse(window.mb78CloudBoard.snapshot())');assert now['pages'][:2]==s['pages'] and now['pages'][2]==[];assert now['lessonV4']['pages'][:2]==s['lessonV4']['pages'];assert now['pi']==2
  pg.evaluate('window.mb338LessonHub.open()');d.get_by_role('button',name='Лабораторія функцій',exact=True).click();assert d.get_by_role('heading',name='Лабораторія функцій').is_visible();d.get_by_role('button',name='Закрити ×').click();pg.wait_for_timeout(100)
  pg.evaluate("window.mb128.setMode('student');window.mb338LessonHub.open()");assert not d.count();assert not errors,errors
  print('PASS hub: metadata, search, page routing, unsaved guard, append, preserved drawings, student guard, viewport',w,h,flush=True);pg.close()
 b.close()
