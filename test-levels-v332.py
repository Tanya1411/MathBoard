from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1280,800),(390,844)]:
  pg=b.new_page(viewport={'width':w,'height':h},has_touch=w<700,is_mobile=w<700)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('dialog',lambda d:d.accept());pg.set_default_timeout(5000)
  pg.set_content((root/'board.html').read_text(),wait_until='domcontentloaded');pg.wait_for_timeout(3500)
  pg.evaluate('''()=>{let b=window.mb78CloudBoard,r=JSON.parse(b.snapshot());r.pi=0;r.pages=[0,1,2,3].map(i=>[{type:'line',_id:i+1,a:{x:40,y:40},b:{x:140+i*10,y:40},color:'#172033',size:2,mb328Given:true}]);r.lessonV4.pages=r.pages.map((_,i)=>({title:'Сторінка '+(i+1),notes:'',mb328Task:{version:1,title:'Завдання '+(i+1),grade:'7',topic:'Геометрія',condition:'Умова '+(i+1),expected:'Авторський результат '+i,criteria:[{kind:'manual',description:'Критерій '+(i+1),hints:['Підказка '+(i+1)]}]}}));if(!b.load(JSON.stringify(r)))throw Error('load failed')}''')
  pg.locator('#mb332-author').evaluate('e=>e.click()');d=pg.locator('#mb328-task');assert d.evaluate('e=>e.open')
  d.get_by_label('Достатній',exact=True).select_option('0');d.get_by_label('Поглиблений',exact=True).select_option('2');d.get_by_role('button',name='Зберегти набір рівнів').click();assert 'три різні сторінки' in d.locator('[role=status]').inner_text()
  d.get_by_label('Достатній',exact=True).select_option('1');d.get_by_role('button',name='Зберегти набір рівнів').click();pg.wait_for_timeout(100);assert not d.count()
  pg.evaluate('''()=>{const b=window.mb78CloudBoard,s=b.snapshot(),raw=JSON.parse(s),a=window.mb332Levels.active();if(!a||a.level!==0||window.mb332Levels.rows(a.group).length!==3||raw.lessonV4.pages[3].mb332Level)throw Error('bad group');b.validate(s);if(!b.load(s))throw Error('roundtrip');raw.lessonV4.pages[0].mb332Level.level=3;let bad=false;try{b.validate(JSON.stringify(raw))}catch{bad=true}if(!bad)throw Error('invalid level accepted')}''')
  pg.evaluate("window.mb128.setMode('student')");pg.locator('#mb328-student').evaluate('e=>e.click()');assert d.get_by_text('Умова 1',exact=True).is_visible();assert not d.get_by_text('Очікуваний результат (для автора)',exact=True).count()
  d.get_by_role('button',name='Поглиблений · Завдання 3').click();assert d.get_by_text('Умова 3',exact=True).is_visible();assert d.get_by_text('Критерій 3',exact=True).first.is_visible();d.locator('.mb330-hints').first.get_by_role('button',name='Показати підказку 1').click();assert d.get_by_text('Підказка 3',exact=True).is_visible()
  d.get_by_role('button',name='Достатній · Завдання 2').click();assert d.get_by_text('Умова 2',exact=True).is_visible()
  d.get_by_role('button',name='Базовий · Завдання 1').click();assert d.get_by_text('Умова 1',exact=True).is_visible()
  rect=d.evaluate('e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,overflow:e.scrollWidth-e.clientWidth})');assert rect['x']>=0 and rect['right']<=w+1 and rect['overflow']<=2,rect
  d.get_by_role('button',name='Перейти до побудови').click();pg.evaluate("window.mb128.setMode('teacher')");
  pg.evaluate('''()=>{const s=JSON.parse(window.mb78CloudBoard.snapshot());if(s.pages.map(x=>x[0].b.x).join(',')!=='140,150,160,170'||s.pi!==0)throw Error('drawings changed')}''')
  pg.locator('#mb332-author').evaluate('e=>e.click()');d.get_by_role('button',name='Роз’єднати рівні').click();pg.wait_for_timeout(100);assert not d.count();pg.evaluate('''()=>{const r=JSON.parse(window.mb78CloudBoard.snapshot());if(r.lessonV4.pages.some(m=>m.mb332Level)||r.lessonV4.pages.some(m=>!m.mb328Task)||r.pages.length!==4)throw Error('unlink destructive')}''')
  assert not errors,errors;print('PASS levels, duplicate rejection, JSON, switching, independent drawings/hints, unlink, viewport',w,h,flush=True);pg.close()
 b.close()
