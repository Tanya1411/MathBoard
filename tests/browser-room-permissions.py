"""Browser regression using local MathBoard and a fake room API; no Google account."""
import json
import subprocess
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from playwright.sync_api import sync_playwright

def check_layers(browser,base):
    for width,height in [(1366,850),(320,568)]:
        page=browser.new_page(viewport=dict(width=width,height=height),has_touch=width<600,service_workers='block')
        page.set_default_timeout(5500)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
        page.goto(base+'/board.html',wait_until='domcontentloaded')
        page.wait_for_function("document.documentElement.dataset.mbStartup==='ready' && window.mb142",timeout=14000)
        panel=page.locator('#mb142-lab')
        rows=panel.locator('.mb142-row')
        def click(b):
            if width<600:b.tap()
            else:b.click()
        def open_layers():
            if width<600:click(page.locator('#mb1708-toolbar [data-menu]'))
            if not page.locator('#v921-layer-top').is_visible() and page.locator('#mb996-more').is_visible():
                click(page.locator('#mb996-more'))
            click(page.locator('#v921-layer-top'))
            panel.wait_for()
            assert not panel.locator('.mb151-tools').count()
        def control(name):
            return panel.locator('[data-a="'+name+'"]')
        def action(name):
            click(control('more'))
            click(panel.locator('[data-action="'+name+'"]'))
        def clear():
            if control('clear').is_visible():click(control('clear'))
        def board():
            return page.evaluate('JSON.parse(mb311RoomBoard.read()).pages[0]')
        open_layers()
        assert 'ще немає' in panel.inner_text()
        click(control('close'))
        box=page.locator('#c').bounding_box()
        for i,tool in enumerate(['pen','rect','circle','line','tri']):
            page.evaluate('tool=>mb19.selectTool(tool)',tool)
            x,y=box['x']+box['width']*.22,box['y']+38+i*41
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x+48,y+27,steps=5)
            page.mouse.up()
        page.evaluate("mb19.selectTool('select')")
        open_layers()
        assert rows.count()==5 and rows.first.locator('b').inner_text()=='Трикутник'
        assert panel.evaluate("""d=>d.scrollHeight<=d.clientHeight+1&&d.scrollWidth<=d.clientWidth+1&&
            [...d.querySelectorAll('.mb142-row button')].every(b=>{
              b.scrollIntoView({block:'nearest'});
              const r=b.getBoundingClientRect();
              return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
            })""")
        clear()
        control('tree').evaluate('t=>t.scrollTop=0')
        assert rows.locator('.mb142-find .mb142-preview').count()==5
        assert rows.first.locator('.mb142-preview').evaluate('s=>s.clientWidth===s.clientHeight && s.clientWidth>=26')
        if width<600:
            assert rows.first.locator('.mb142-find').evaluate('b=>b.offsetWidth>=44 && b.offsetHeight>=44')
        assert rows.first.locator('.mb142-preview path').get_attribute('d').endswith('Z')
        assert not control('up').is_visible()
        original=board()
        assert original[3]['mb18EndpointNames']==['A','B']
        for term in ['AB','В–А','А В','ba','відрізок ВА']:
            control('search').fill(term)
            assert rows.count()==1 and rows.first.locator('b').inner_text()=='Відрізок AB'
            assert control('total').inner_text()=='1 з 5'
        control('search').press('Enter')
        page.locator('#mb142-highlight').wait_for()
        assert not panel.is_visible() and board()==original
        open_layers()
        clear()
        click(rows.first.locator('label'))
        assert control('up').is_disabled() and control('down').is_enabled()
        click(control('down'))
        assert board()==original[:3]+original[4:]+original[3:4]
        click(control('up'))
        assert board()==original
        click(rows.nth(1).locator('label'))
        click(control('down'))
        assert board()==original[:2]+original[3:]+original[2:3]
        click(control('up'))
        assert board()==original
        clear()
        click(rows.first.get_by_role('button',name='Закріпити',exact=True))
        control('filter').select_option('pin')
        assert rows.count()==1 and board()[-1]['groupLocked']
        pinned=board()
        click(rows.first.locator('.mb142-preview'))
        page.locator('#mb142-highlight').wait_for()
        assert board()==pinned and not panel.is_visible()
        open_layers()
        clear()
        control('filter').select_option('pin')
        click(rows.first.locator('label'))
        assert not control('up').is_visible() and not control('down').is_visible()
        clear()
        click(rows.first.get_by_role('button',name='Відкріпити',exact=True))
        assert rows.count()==0 and not board()[-1].get('groupLocked')
        control('filter').select_option('all')
        click(rows.last.get_by_role('button',name='Сховати',exact=True))
        control('filter').select_option('hidden')
        assert rows.count()==1 and board()[0]['layerHidden']
        click(rows.first.locator('.mb142-preview'))
        assert panel.is_visible() and board()[0]['layerHidden'] and 'приховано' in control('status').inner_text()
        click(rows.first.get_by_role('button',name='Показати',exact=True))
        assert not board()[0].get('layerHidden')
        control('filter').select_option('all')
        control('search').fill('коло')
        assert rows.count()==1
        click(rows.first.locator('label'))
        action('rename')
        panel.locator('form input').fill('Коло О')
        click(panel.locator('form [type=submit]'))
        assert board()[2]['layerName']=='Коло О'
        action('folder')
        panel.locator('form input').fill('Урок / Фігури')
        click(panel.locator('form [type=submit]'))
        assert board()[2]['mb142Folder']=='Урок/Фігури'
        control('search').fill('')
        click(panel.locator('.mb142-folder button').first)
        assert rows.count()==4
        click(panel.locator('.mb142-folder button').first)
        click(rows.filter(has_text='Коло О').locator('label'))
        action('front')
        assert board()[-1]['layerName']=='Коло О'
        action('copy')
        assert len(board())==6
        selected=panel.locator('.mb142-row.chosen b')
        title=selected.inner_text()
        assert title=='Коло О 2'
        click(control('down'))
        assert selected.inner_text()==title and '2 з 6' in control('status').inner_text()
        click(control('up'))
        assert selected.inner_text()==title
        clear()
        control('search').fill('Фігури')
        control('search').press('Enter')
        assert panel.is_visible() and rows.count()==2
        click(control('all'))
        action('lock')
        assert sum(bool(it.get('groupLocked')) for it in board())==2
        action('unlock')
        assert not any(it.get('groupLocked') for it in board())
        clear()
        click(rows.first.locator('label'))
        before=board()
        action('find')
        page.locator('#mb142-highlight').wait_for()
        assert board()==before and not panel.is_visible()
        open_layers()
        clear()
        prop=page.locator('#v921-layers')
        def field(name):
            return prop.locator('[data-l="'+name+'"]')
        assert not control('bar').is_visible()
        click(rows.first.locator('.mb142-name'))
        prop.wait_for()
        assert field('heading').inner_text()==title and field('preview').locator('svg').count()==1
        assert not panel.is_visible() and not prop.locator('.v921-layer-row,[data-l=list]').count()
        page.keyboard.press('Escape')
        panel.wait_for()
        click(control('close'))
        panel.wait_for(state='hidden')
        assert not errors,errors
        print('PASS layers',width,'preview shortcut, segment search, touch, visibility, pin, filter, folder, rename, stable order, duplicate, multi-select and locate',flush=True)
        # A mask must not hide new ink, exempt ink or a partly erased marker.
        def stroke(idx,ty,y,a,b,w,**kwargs):
            return dict(type=ty,_id=idx,pts=[dict(x=a,y=y),dict(x=b,y=y)],color='#263245',size=w,**kwargs)
        sample=[
            stroke(1,'pen',41,30,100,2,layerName='Стерто повністю'),
            stroke(2,'eraser',41,22,110,12),
            stroke(3,'marker',82,35,102,2,layerName='Маркер частково'),
            stroke(4,'eraser',82,30,67,22),
            stroke(5,'pen',122,42,110,2,layerName='Захищений'),
            stroke(6,'eraser',122,21,130,18,keepInkIds=[5]),
            stroke(7,'pen',41,30,100,2,layerName='Написано після гумки'),
            stroke(8,'marker',155,30,100,2,layerName='Стертий маркер'),
            stroke(9,'eraser',155,25,115,30),
            stroke(10,'pen',185,30,100,2,layerName='Прихована гумка'),
            stroke(11,'eraser',185,25,115,20,layerHidden=True),
            dict(type='pent',_id=12,a=dict(x=38,y=50),b=dict(x=118,y=124),size=2,color='#1d2433')
        ]
        page.evaluate('data=>{mb78CloudBoard.load(JSON.stringify({pi:0,pages:[data],imgs:{}}));mb19.selectTool("pen")}',sample)
        start=board()
        open_layers()
        clear()
        assert rows.count()==5 and control('total').inner_text()=='5'
        assert set(rows.locator('b').all_inner_texts())=={'Маркер частково','Захищений','Написано після гумки','Прихована гумка','П’ятикутник'}
        def view():
            return page.evaluate('mb311RoomBoard.presentationView()')
        def move_with_panel(dlg):
            c=page.locator('#c').bounding_box()
            r=dlg.bounding_box()
            x=c['x']+30
            y=c['y']+min(66,(r['y']-c['y'])/2) if r['x']<x+90 else c['y']+50
            v=view()
            if width<600:
                ses=page.context.new_cdp_session(page)
                for k in range(8):
                    ses.send('Input.dispatchTouchEvent',dict(type='touchStart' if k==0 else 'touchMove',touchPoints=[dict(x=x+12*k,y=y+k)]))
                ses.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
                ses.detach()
            else:
                page.mouse.move(x,y)
                page.mouse.down()
                page.mouse.move(x+84,y+7,steps=10)
                page.mouse.up()
            page.wait_for_function('x=>Math.abs(mb311RoomBoard.presentationView().x-x)>25',arg=v['x'])
            after=view()
            assert dlg.is_visible() and abs(v['x']-after['x'])>25 and after['w']==v['w']
            assert board()==start
            if width>=600:
                page.mouse.move(x,y)
                page.mouse.wheel(0,-120)
                page.wait_for_function('w=>mb311RoomBoard.presentationView().w<w',arg=v['w'])
            assert dlg.is_visible() and board()==start
        move_with_panel(panel)
        control('search').fill('маркер')
        assert rows.count()==1
        click(rows.first.get_by_role('button',name='Властивості — Маркер частково'))
        prop.wait_for()
        assert field('heading').inner_text()=='Маркер частково' and field('name').input_value()=='Маркер частково'
        assert not prop.locator('[data-l=list]').count() and not field('x').is_visible()
        assert prop.evaluate('d=>d.scrollWidth<=d.clientWidth+1 && d.scrollHeight<=d.clientHeight+1')
        move_with_panel(prop)
        click(prop.locator('[data-l=return]'))
        panel.wait_for()
        assert control('search').input_value()=='маркер' and rows.count()==1
        click(rows.first.locator('label'))
        action('classic')
        prop.wait_for()
        assert prop.locator('[data-l=edit]').is_visible()
        click(prop.locator('[data-l=return]'))
        panel.wait_for()
        assert panel.locator('.mb142-row.chosen').count()==1 and control('search').input_value()=='маркер'
        assert board()==start
        click(control('close'))
        panel.wait_for(state='hidden')
        assert not errors,errors
        print('PASS layer pan, eraser filtering, properties and return',width,flush=True)
        sample=[stroke(i,'pen',50+i,40,135,2) for i in range(1,15)]
        sample[5]['groupLocked']=True
        sample[6]['layerName']='Виділено'
        sample.append(dict(type='rect',_id=15,a=dict(x=38,y=50),b=dict(x=118,y=124),size=2,color='#1d2433'))
        page.evaluate('data=>mb78CloudBoard.load(JSON.stringify({pi:0,pages:[data],imgs:{}}))',sample)
        start=board()
        open_layers()
        clear()
        bundles=panel.locator('.mb142-ink')
        assert bundles.count()==2 and rows.count()==3 and control('total').inner_text()=='15'
        click(bundles.first.locator('input'))
        assert control('count').inner_text()=='Вибрано 7'
        clear()
        click(bundles.first.locator('button'))
        assert rows.count()==10 and board()==start
        click(bundles.first.locator('button'))
        assert rows.count()==3
        control('search').fill('Штрих 12')
        assert rows.count()==1 and bundles.count()==0
        control('search').fill('')
        control('filter').select_option('shapes')
        assert rows.count()==1 and rows.first.locator('b').inner_text()=='Прямокутник'
        control('filter').select_option('ink')
        assert rows.count()==14 and bundles.count()==0
        y=control('tree').evaluate('e=>{e.scrollTop=135;return e.scrollTop}')
        layer_title=rows.nth(3).locator('b').inner_text()
        click(rows.nth(3).locator('.mb142-name'))
        prop.wait_for()
        assert field('heading').inner_text()==layer_title
        click(prop.locator('[data-l=return]'))
        panel.wait_for()
        assert control('filter').input_value()=='ink' and control('tree').evaluate('e=>e.scrollTop')==y
        assert board()==start and not errors,errors
        print('PASS folding, bulk selection, filters and scroll restoration',width,flush=True)
        click(control('close'))
        # Opening a layer name, changing only its title and saving must never round its coordinates.
        def shape(kind,i,**kw):
            return dict(type=kind,_id=i,a=dict(x=38.123456+i,y=50.345678),b=dict(x=118+i,y=124),size=2,color='#1d2433',**kw)
        sample=[shape('pent',1),shape('rect',2,boardGroup='g'),shape('tri',3,boardGroup='g'),shape('circle',4,groupLocked=True)]
        page.evaluate('data=>mb78CloudBoard.load(JSON.stringify({pi:0,pages:[data],imgs:{}}))',sample)
        original=board()
        open_layers()
        clear()
        click(rows.first.locator('.mb142-name'))
        assert field('apply').is_disabled() and field('name').is_disabled()
        click(field('pin'))
        assert field('name').is_enabled() and not board()[-1].get('groupLocked')
        click(field('pin'))
        click(field('return'))
        panel.wait_for()
        click(rows.last.locator('.mb142-name'))
        assert field('heading').inner_text()=='П’ятикутник'
        field('name').fill('Фігура 1')
        click(field('apply'))
        panel.wait_for()
        assert rows.last.locator('b').inner_text()=='Фігура 1'
        assert board()==[dict(original[0],layerName='Фігура 1'),*original[1:]]
        # Editing X alone leaves the original fractional Y untouched, even after reordering.
        click(rows.last.locator('.mb142-name'))
        click(field('position').locator('summary'))
        click(field('up'))
        assert board()[1]['layerName']=='Фігура 1'
        click(field('down'))
        field('x').fill('')
        click(field('apply'))
        assert prop.is_visible() and 'координати' in field('status').inner_text()
        field('x').fill('200')
        field('x').press('Enter')
        panel.wait_for()
        after=board()
        assert after[0]['a']['x']!=original[0]['a']['x'] and after[1:]==original[1:]
        assert all(after[0][p]['y']==original[0][p]['y'] for p in ['a','b'])
        click(rows.nth(1).locator('label'))
        assert control('count').inner_text()=='Вибрано 2'
        click(rows.nth(1).locator('.mb142-name'))
        assert field('group').is_visible() and not field('order').is_visible()
        click(field('group').locator('summary'))
        click(field('tools').get_by_text('Сховати всі',exact=True))
        assert all(o.get('layerHidden') for o in board()[1:3])
        click(field('tools').get_by_text('Показати всі',exact=True))
        click(field('return'))
        panel.wait_for()
        assert control('count').inner_text()=='Вибрано 2' and board()==after
        assert not errors,errors
        print('PASS direct properties, precision, keyboard save, order, pin and group controls',width,flush=True)
        if width<600:
            click(control('close'))
            sample=[stroke(i,'pen',60,30,45,2) for i in range(1,101)]+[shape('rect',101)]
            page.evaluate('data=>mb78CloudBoard.load(JSON.stringify({pi:0,pages:[data],imgs:{}}))',sample)
            open_layers()
            clear()
            control('filter').select_option('ink')
            assert control('total').inner_text()=='100 з 101'
            assert panel.locator('header').evaluate('''h=>h.scrollWidth<=h.clientWidth+1 &&
                h.querySelector('h2').offsetHeight<32 &&
                [...h.children].every(c=>c.scrollWidth<=c.clientWidth+1)''')
            click(control('all'))
            assert control('count').inner_text()=='Вибрано 100'
            print('PASS narrow layer header, three-digit filter count and select all',width,flush=True)
        page.close()


def open_room_settings(page):
    page.locator('#mb669-menu .mb670-service').click()
    page.locator('#mb-room-panel [data-manage]').click(timeout=5000)

ROOT=Path(__file__).resolve().parents[1]/'public'
ROOM='a'*64
TOKEN='b'*64
ORIGIN='https://rooms.fixture.invalid'
handler=partial(SimpleHTTPRequestHandler,directory=str(ROOT))
server=ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        from browser_lesson_files import check_lesson_files
        check_lesson_files(browser,base)
        from browser_pdf import check_pdf
        check_pdf(browser,base)
        check_layers(browser,base)
        # Separate the browser's native focus behavior from the application's scripts.
        probe=browser.new_page()
        probe.set_content('<dialog id="probe"><form><button id="cancel" type="button" autofocus>Cancel</button><button type="submit">OK</button></form></dialog>')
        native=probe.evaluate("""() => {const d=document.getElementById('probe'),b=document.getElementById('cancel');d.showModal();b.focus({preventScroll:true});return {active:document.activeElement.id,hasFocus:document.hasFocus(),modal:d.matches(':modal'),ua:navigator.userAgent};}""")
        print('NATIVE DIALOG FOCUS',json.dumps(native),flush=True)
        probe.close()
        assert native['active']=='cancel', 'Native browser modal focus failed before loading MathBoard'
        isolated=browser.new_page()
        isolated.set_content('<main>MathBoard dialog isolation</main>')
        isolated.add_script_tag(path=str(ROOT/'action-dialogs.js'))
        isolated.evaluate("() => {void window.mbDialogs.confirm('Видалити тестовий об’єкт?')}")
        isolated.locator('#mb-action-dialog').wait_for(state='visible')
        print('ISOLATED ACTION DIALOG',json.dumps(isolated.evaluate("() => ({active:document.activeElement.textContent,tag:document.activeElement.tagName,modal:document.querySelector('#mb-action-dialog').matches(':modal')})"),ensure_ascii=False),flush=True)
        isolated.close()
        # Real DOM regression: regrouping must keep Classroom and Calendar fields
        # discoverable during construction, including repeated opens after close.
        workspace=browser.new_page()
        workspace_errors=[]
        workspace.on('pageerror',lambda e:workspace_errors.append(str(e)))
        course_posts=[]
        publication_posts=[]
        pending_course={'accepted':False,'checks':0}
        def workspace_classroom(route):
            if '/courseWork?' in route.request.url:
                route.fulfill(json={'courseWork':[{'id':'old-assignment','title':'Existing assignment','workType':'ASSIGNMENT','state':'PUBLISHED','alternateLink':'https://classroom.google.com/c/Y2xhc3M/a/YXNzaWdubWVudA/details'}]})
            elif route.request.method=='POST' and route.request.url.endswith(('/courseWork','/announcements')):
                body=route.request.post_data_json
                publication_posts.append((route.request.url,body))
                route.fulfill(json={'id':'publication-'+str(len(publication_posts)),'state':body['state']})
            elif route.request.method=='POST':
                body=route.request.post_data_json
                course_posts.append(body)
                pending_course['accepted']=False
                route.fulfill(json={'id':'created-course','name':body['name'],'courseState':'PROVISIONED','alternateLink':'https://classroom.google.com/c/Y3JlYXRlZA'})
            elif '/courses/created-course?' in route.request.url:
                pending_course['checks']+=1
                route.fulfill(json={'id':'created-course','name':course_posts[-1]['name'],'courseState':'ACTIVE' if pending_course['accepted'] else 'PROVISIONED'})
            else:
                rows=[{'id':'test-course','name':'Test class','courseState':'ACTIVE'}]
                if course_posts:
                    rows.append({'id':'created-course','name':course_posts[-1]['name'],'courseState':'ACTIVE' if pending_course['accepted'] else 'PROVISIONED','alternateLink':'https://classroom.google.com/c/Y3JlYXRlZA'})
                route.fulfill(json={'courses':rows})
        workspace.route('https://classroom.googleapis.com/**',workspace_classroom)
        workspace.route('https://www.googleapis.com/calendar/v3/**',lambda r:r.fulfill(json={'items':[]}))
        # Never send fixture credentials to an external API, including a mistyped URL.
        workspace.route('**/*',lambda r:r.fallback() if r.request.url.startswith(('https://classroom.googleapis.com/v1/','https://www.googleapis.com/calendar/v3/')) else r.abort())
        workspace.set_content('<main>Workspace dialog fixture<div class="bar"><div class="top" style="display:flex"><button id="mb-teacher-menu-login">Account</button></div></div><nav id="mb709-board-tabs"><button id="mb721-save-indicator">Drive</button></nav><div id="mb18-board-pop"><div class="mb18-pop-grid"></div></div></main>')
        workspace.evaluate("""() => {
          window.MMCO_GOOGLE_CONFIG={clientId:'fixture.apps.googleusercontent.com',classroomEnabled:true,calendarEnabled:true};
          window.google={accounts:{oauth2:{initTokenClient(){}}}};
          window.mbUnifiedAccount={active:()=>true,workspaceGrant:()=>({accessToken:'fixture-token',expires:Date.now()+600000})};window.mbDialogs={confirm:async()=>true};
          const board={id:'a'.repeat(64),locator:'b'.repeat(184),name:'Test board',enabled:true,revision:1};
          window.mbPermanentBoards={available:()=>true,local:()=>[{id:'default',name:'Test board',active:true,pageCount:1}],list:async()=>[],create:async()=>board,url:m=>'https://mathboard.pp.ua/board?mbWorkspace='+m.id.slice(0,32)+'&mbSharedCopy=1#mbshare='+m.id+'.'+m.locator};
        }""")
        workspace.add_script_tag(path=str(ROOT/'google-workspace.js'))
        assert workspace.locator('#mb654-classroom').count()==0, 'Classroom must not have a standalone button'
        assert workspace.locator('#mb654-calendar').count()==1, 'Calendar remains available'
        # Meet no longer occupies a toolbar slot. The account menu uses its dialog API.
        assert workspace.locator('#mb-meet-button').count()==0
        assert workspace.evaluate("window.mbGoogleMeet.available()")
        # Meet controls: no outbound navigation or camera/microphone access in the fixture.
        workspace.evaluate("() => {window.mb710Boards={active:()=>window.fixtureBoard||'a'}}")
        workspace.evaluate("window.mbGoogleMeet.open()")
        md=workspace.locator('#mb-meet-dialog')
        assert md.is_visible()
        assert md.locator('.mb-meet-primary').get_attribute('href')=='https://meet.new/'
        mi=md.locator('[data-meet-input]')
        mi.fill('https://meet.google.com.evil.invalid/abc-defg-hij')
        assert md.locator('[data-meet-join]').get_attribute('aria-disabled')=='true'
        assert md.locator('[data-meet-copy]').is_disabled()
        mi.fill('abc-defg-hij')
        assert md.locator('[data-meet-join]').get_attribute('href')=='https://meet.google.com/abc-defg-hij'
        assert md.locator('[data-meet-join]').get_attribute('rel')=='noopener noreferrer'
        assert md.locator('[data-meet-copy]').is_enabled()
        md.locator('[data-meet-clear]').click()
        assert mi.input_value()==''
        md.locator('[data-meet-close]').click()
        md.wait_for(state='detached')
        workspace.evaluate("window.mbGoogleMeet.open()")
        assert workspace.locator('#mb-meet-dialog').is_visible()
        workspace.keyboard.press('Escape')
        workspace.locator('#mb-meet-dialog').wait_for(state='detached')
        for service in ['classroom','calendar','classroom']:
            workspace.evaluate("(kind)=>window.mbWorkspaceClassroom.open(kind)",service)
            wd=workspace.locator('#mb654-workspace')
            wd.wait_for(state='visible')
            assert wd.evaluate("(d)=>d.matches(':modal')")
            assert wd.locator('[data-workspace-content]').is_visible()
            if service=='classroom':
                wd.locator('[data-courses] option[value=test-course]').wait_for(state='attached')
                assert wd.locator('[data-courses] option').first.text_content()=='Test class'
                wd.get_by_text('Мої чернетки',exact=True).click()
                assert wd.locator('[data-action=drafts]').is_visible()
                assert wd.locator('[data-state]').get_attribute('aria-label')=='Підключено'
                assert wd.locator('[data-state] [data-state-check]').is_visible()
                assert not wd.locator('[data-state] [data-state-off]').is_visible()
                wd.locator('[data-course-new] summary').click()
                wd.locator('[data-course-name]').fill('Test new class')
                wd.locator('[data-action=course-create]').click()
                wd.locator('[data-status]').filter(has_text='Підтвердьте його в Google Classroom').wait_for(state='visible')
                assert wd.locator('[data-course-pending]').is_visible()
                assert wd.locator('[data-course-pending] a').get_attribute('href')=='https://classroom.google.com/c/Y3JlYXRlZA'
                assert course_posts[-1]=={'name':'Test new class','ownerId':'me','courseState':'PROVISIONED'}
                wd.locator('[data-action=list]').click()
                wd.locator('[data-status]').filter(has_text='очікують підтвердження: 1').wait_for(state='visible')
                assert wd.locator('[data-courses] option[value=created-course]').count()==0
                assert wd.locator('[data-course-pending] a').get_attribute('href')=='https://classroom.google.com/c/Y3JlYXRlZA'
                pending_course['accepted']=True
                before_checks=pending_course['checks']
                if len(course_posts)==1:
                    workspace.evaluate("window.dispatchEvent(new Event('focus'))")
                # Second Classroom visit verifies timer polling without a manual refresh.
                wd.locator('[data-courses] option[value=created-course]').wait_for(state='attached',timeout=15000)
                wd.locator('[data-course-pending]').wait_for(state='hidden')
                assert pending_course['checks']>before_checks
                assert 'підтверджено' in wd.locator('[data-status]').text_content()
                wd.locator('[data-board-choice] option[value="local:default"]').wait_for(state='attached')
                assert wd.locator('[data-title]').input_value()=='Test board'
                assert wd.locator('[name=mb-class-publication][value=DRAFT]').is_checked()
                assert wd.locator('[data-action=create]').text_content()=='Зберегти чернетку завдання'
                wd.locator('[data-action=create]').click()
                wd.locator('[data-status]').filter(has_text='Чернетку з посиланням створено').wait_for(state='visible')
                assert publication_posts[-1][1]['state']=='DRAFT'
                wd.locator('[name=mb-class-publication][value=PUBLISHED]').check()
                assert wd.locator('[data-action=create]').text_content()=='Опублікувати завдання'
                wd.locator('[data-action=create]').click()
                wd.locator('[data-status]').filter(has_text='Опубліковано постійне').wait_for(state='visible')
                post=publication_posts[-1]
                assert post[0].endswith('/courseWork')
                assert post[1]['state']=='PUBLISHED'
                assert post[1]['materials'][0]['link']['url'].endswith('a'*64+'.'+'b'*184)
                wd.locator('[data-publish-kind]').select_option('announcement')
                assert wd.locator('[data-action=create]').text_content()=='Опублікувати допис'
                wd.locator('[name=mb-class-publication][value=DRAFT]').check()
                assert wd.locator('[data-action=create]').text_content()=='Зберегти чернетку допису'
                wd.locator('[name=mb-class-publication][value=PUBLISHED]').check()
                wd.locator('[data-action=create]').click()
                wd.locator('[data-status]').filter(has_text='Опубліковано постійне').wait_for(state='visible')
                assert publication_posts[-1][0].endswith('/announcements')
                assert publication_posts[-1][1]['materials']==post[1]['materials']
                wd.locator('[data-publish-kind]').select_option('existing')
                assert not wd.locator('[data-publication-mode]').is_visible()
                assert wd.locator('[data-action=create]').text_content()=='Підготувати посилання'
                wd.locator('[data-assignment-choice] option[value=old-assignment]').wait_for(state='attached')
                before=len(publication_posts)
                wd.locator('[data-action=create]').click()
                wd.locator('[data-manual-assignment]').wait_for(state='visible')
                assert wd.locator('[data-board-link]').input_value()==post[1]['materials'][0]['link']['url']
                assert wd.locator('[data-assignment-link]').get_attribute('href').endswith('/details')
                assert len(publication_posts)==before
            else:
                wd.get_by_text('Керування подіями',exact=True).click()
                assert wd.locator('[data-action=event-edit]').is_visible()
                wd.locator('[data-action=list]').click()
                try:
                    wd.locator('[data-status]').filter(has_text='Події на 30 днів: 0').wait_for(state='visible',timeout=10000)
                except Exception:
                    print('CALENDAR LIST STATUS',wd.locator('[data-status]').text_content(),flush=True)
                    raise
            wd.locator('[data-close]').click()
            wd.wait_for(state='detached')
        assert not workspace_errors,workspace_errors
        print('PASS Workspace Classroom and Calendar dialog construction and reopen',flush=True)
        # Exercise the actual integration dialogs at narrow viewport sizes.
        # API calls still use the intercepted fixture; never open a real conference.
        def assert_dialog_fits(d):
            dimensions=d.evaluate("""d=>{const r=d.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight,client:d.clientWidth,scroll:d.scrollWidth};}""")
            assert dimensions['left']>=-1 and dimensions['right']<=dimensions['w']+1,dimensions
            assert dimensions['top']>=-1 and dimensions['bottom']<=dimensions['h']+1,dimensions
            assert dimensions['scroll']<=dimensions['client']+2,dimensions
        for width,height in [(360,640),(390,844),(768,1024),(1024,768)]:
            workspace.set_viewport_size({'width':width,'height':height})
            workspace.evaluate("window.mbGoogleMeet.open()")
            md=workspace.locator('#mb-meet-dialog')
            md.wait_for(state='visible')
            assert_dialog_fits(md)
            md.locator('[data-meet-input]').fill('abc-defg-hij')
            assert md.locator('[data-meet-join]').get_attribute('aria-disabled')!='true'
            md.locator('[data-meet-clear]').click()
            md.locator('[data-meet-close]').click()
            md.wait_for(state='detached')
            workspace.evaluate("window.mbWorkspaceClassroom.open('classroom')")
            wd=workspace.locator('#mb654-workspace')
            wd.wait_for(state='visible')
            wd.locator('[data-courses] option[value=test-course]').wait_for(state='attached')
            wd.locator('[name=mb-class-publication][value=PUBLISHED]').check()
            assert wd.locator('[data-action=create]').text_content()=='Опублікувати завдання'
            wd.locator('[name=mb-class-publication][value=DRAFT]').check()
            assert_dialog_fits(wd)
            wd.locator('[data-close]').click()
            wd.wait_for(state='detached')
            print('PASS Google dialogs fit '+str(width)+'x'+str(height),flush=True)
        assert not workspace_errors,workspace_errors
        workspace.close()
        ctx=browser.new_context(viewport={'width':1440,'height':900},service_workers='block')
        ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
        p=ctx.new_page()
        # Exercise preflight without a configured account, camera or external traffic.
        checks=[];sdk_fetches=[]
        def video_check(route):
            if route.request.method=='OPTIONS':
                return route.fulfill(status=204,headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'content-type'})
            checks.append(route.request.post_data_json)
            return route.fulfill(json=({'configured':False,'previewReady':True} if len(checks)==3 else {'configured':len(checks)>1}),headers={'Access-Control-Allow-Origin':base})
        def client_fixture(route):
            sdk_fetches.append(True)
            if len(sdk_fetches)==1:
                return route.abort()
            return route.fulfill(content_type='application/javascript',body="window.LivekitClient={Room:class {constructor(){throw Error('unexpected connection')}},RoomEvent:{}}")
        p.route('**/rooms-config.js',lambda r:r.fulfill(content_type='application/javascript',body="window.MB_ROOMS_CONFIG={endpoint:"+json.dumps(ORIGIN)+"};"))
        p.route(ORIGIN+'/api/rooms',video_check)
        p.route('**/vendor/livekit-client.umd.js',client_fixture)
        p.add_init_script('''window.captureRequests=0;
          for(const name of ['getUserMedia','getDisplayMedia'])Object.defineProperty(navigator.mediaDevices,name,{value:async()=>{window.captureRequests++;throw Error('unexpected capture')}});''')
        startup_errors=[]
        p.on('pageerror',lambda e:startup_errors.append({'message':str(e),'stack':e.stack}))
        p.goto(base+'/board.html',wait_until='domcontentloaded')
        p.wait_for_function("typeof window.mb311RoomBoard?.read==='function'")
        p.locator('.bar > .top > #mb-teacher-menu-login').wait_for(state='attached')
        assert p.locator('#mb-meet-button').count()==0
        # Purple video shortcut stays accessible on personal boards without starting media.
        local_video=p.locator('.bar > .top > #mb-livekit-open')
        gate=p.locator('#mb310-rooms')
        for width,height in [(1440,900),(900,768),(390,844)]:
            p.set_viewport_size({'width':width,'height':height})
            if width<700:
                p.wait_for_function("document.body.classList.contains('mb1708-mobile')")
                p.locator('#mb1708-toolbar [data-menu]').click()
                p.wait_for_function("document.body.classList.contains('mb1708-open')")
            local_video.wait_for(state='visible')
            assert local_video.get_attribute('title') is None
            assert local_video.get_attribute('aria-haspopup')=='dialog'
            assert local_video.get_attribute('aria-controls')=='mb310-rooms'
            assert p.locator('.bar > .top > #mb-livekit-open + #mb-teacher-menu-login').count()==1
            box=local_video.bounding_box()
            assert box and box['x']>=0 and box['x']+box['width']<=width+1,box
            local_video.click()
            gate.wait_for(state='visible',timeout=7000)
            assert gate.get_attribute('data-room-screen')=='video'
            assert gate.locator('[data-room-heading]').inner_text()=='Відеозустріч MathBoard'
            assert not gate.locator('[data-room-home]').is_visible()
            assert gate.locator('[data-video-create]').is_visible()
            assert gate.locator('[data-video-join]').is_visible()
            assert not gate.locator('[data-video-existing]').is_visible()
            hint=gate.locator('[data-video-entry-hint]')
            hint.wait_for(state='visible')
            assert 'приватній спільній кімнаті' in hint.inner_text()
            assert 'не вмикаються автоматично' in hint.inner_text()
            assert not gate.locator('[data-video-results]').is_visible()
            check=gate.locator('[data-video-check]')
            if width==1440:
                assert not checks and not sdk_fetches
                check.click()
                gate.locator('[data-video-client][data-result=issue]').wait_for(state='visible')
                gate.locator('[data-video-server][data-result=issue]').wait_for(state='visible')
                assert len(checks)==1
            check.click()
            for target in ('browser','client','server'):
                gate.locator('[data-video-'+target+'][data-result=ok]').wait_for(state='visible',timeout=12000)
            calls=gate.locator('[data-video-calls-row]')
            if width==900:
                calls.wait_for(state='visible')
                assert 'Вимкнено' in calls.inner_text()
                assert 'Тестовий сервер доступний' in gate.locator('[data-video-server]').inner_text()
                check.click()
                gate.locator('[data-video-server][data-result=ok]').wait_for(state='visible')
            assert not calls.is_visible()
            assert len(sdk_fetches)==2
            assert all(body=={'action':'video-availability'} for body in checks)
            assert p.evaluate('window.captureRequests')==0
            assert gate.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
            assert p.locator('#mb-livekit-panel').count()==0
            print('PASS video readiness, retry, no capture or room '+str(width)+'x'+str(height),flush=True)
            # Both video actions use the existing secure room flows, with Back to video.
            gate.locator('[data-video-create]').click()
            assert gate.get_attribute('data-room-screen')=='create'
            assert gate.locator('[data-room-heading]').inner_text()=='Підготувати відеозустріч'
            assert not gate.locator('[data-create-kind]').is_visible()
            assert gate.locator('[data-create-kind]').input_value()=='demo'
            assert gate.locator('[data-video-demo-note]').is_visible()
            assert 'Демонстрація дошки ввімкнена' in gate.locator('[data-video-demo-note]').inner_text()
            gate.locator('[data-room-back]').click()
            assert gate.get_attribute('data-room-screen')=='video'
            gate.locator('[data-video-join]').click()
            assert gate.get_attribute('data-room-screen')=='join'
            gate.locator('[data-room-back]').click()
            assert gate.get_attribute('data-room-screen')=='video'
            assert not gate.locator('[data-room-video]').is_visible()
            assert p.locator('#mb-livekit-panel').count()==0
            assert not p.evaluate("document.body.classList.contains('mb1708-open')")
            gate.locator('[data-dismiss]').click()
            gate.wait_for(state='hidden')
            print('PASS personal video shortcut '+str(width)+'x'+str(height),flush=True)
        p.set_viewport_size({'width':1440,'height':900})
        p.wait_for_function("!document.body.classList.contains('mb1708-mobile')")
        open_room_settings(p)
        gate.wait_for(state='visible')
        assert gate.get_attribute('data-room-screen')=='home'
        assert gate.locator('[data-room-heading]').inner_text()=='Спільна робота'
        assert gate.locator('[data-room-home]').is_visible()
        assert not gate.locator('[data-video-create]').is_visible()
        gate.locator('[data-room-nav="create"]').click()
        assert gate.locator('[data-create-kind]').is_visible()
        assert gate.locator('[data-create-kind]').input_value()=='standard'
        assert not gate.locator('[data-video-demo-note]').is_visible()
        gate.locator('[data-room-back]').click()
        assert gate.get_attribute('data-room-screen')=='home'
        gate.locator('[data-dismiss]').click()
        gate.wait_for(state='hidden')
        p.bring_to_front()
        p.wait_for_function("document.hasFocus()",timeout=5000)
        print('BOARD NATIVE DIALOG',json.dumps(p.evaluate("""() => {const d=document.createElement('dialog'),b=document.createElement('button');d.id='mb-native-probe';b.textContent='Probe';b.autofocus=true;d.append(b);document.body.append(d);d.showModal();b.focus();const result={active:document.activeElement===b,tag:document.activeElement.tagName};d.close();d.remove();return result;}""")),flush=True)
        # Real themed dialogs: reject safely, accept explicitly, preserve a parent dialog and enter text.
        def assert_compact_action_dialog(modal):
            dimensions=modal.evaluate("""d=>{const r=d.getBoundingClientRect(), f=d.querySelector('form').getBoundingClientRect();return {height:r.height,formHeight:f.height,width:r.width,viewportWidth:innerWidth,viewportHeight:innerHeight,center:r.top+r.height/2};}""")
            assert dimensions['height']<=dimensions['formHeight']+8,dimensions
            assert dimensions['height']<dimensions['viewportHeight']*0.6,dimensions
            assert dimensions['width']<=dimensions['viewportWidth']-16,dimensions
            assert abs(dimensions['center']-dimensions['viewportHeight']/2)<=4,dimensions
        p.evaluate("""() => {window.__mbFocusTrace=[];for(const type of ['focusin','focusout']) document.addEventListener(type,e=>{const a=e.target;window.__mbFocusTrace.push({type,tag:a.tagName,id:a.id,text:a.tagName==='BUTTON'?a.textContent:'',dialog:a.closest?.('dialog')?.id});if(window.__mbFocusTrace.length>30)window.__mbFocusTrace.shift();},true);}""")
        p.evaluate("""() => {window.__mbDialogResult='pending';window.mbDialogs.confirm('Видалити тестовий об’єкт?').then(v=>window.__mbDialogResult=v);}""")
        modal=p.locator('#mb-action-dialog')
        modal.wait_for(state='visible')
        assert_compact_action_dialog(modal)
        try:
            p.wait_for_function("document.activeElement?.textContent==='Скасувати' && document.activeElement?.closest('#mb-action-dialog')",timeout=5000)
        except Exception:
            print('DIALOG FOCUS DIAGNOSTICS',json.dumps(p.evaluate("""() => {const describe=a=>a?{tag:a.tagName,id:a.id,cls:a.className,text:a.tagName==='BUTTON'?a.textContent:'',display:getComputedStyle(a).display,visibility:getComputedStyle(a).visibility,disabled:a.disabled,tabIndex:a.tabIndex,autofocus:a.hasAttribute('autofocus'),rects:a.getClientRects().length}:null;const d=document.getElementById('mb-action-dialog');return {hasFocus:document.hasFocus(),visibility:document.visibilityState,modal:d?.matches(':modal'),ancestors:[d,d?.querySelector('form'),document.body,document.documentElement].filter(Boolean).map(x=>({tag:x.tagName,id:x.id,inert:x.inert,display:getComputedStyle(x).display,visibility:getComputedStyle(x).visibility,contentVisibility:getComputedStyle(x).contentVisibility})),active:describe(document.activeElement),openDialogs:[...document.querySelectorAll('dialog[open]')].map(x=>x.id),buttons:[...(d?.querySelectorAll('button')||[])].map(describe),trace:window.__mbFocusTrace};}"""),ensure_ascii=False),flush=True)
            print('FOCUS WITH STYLES DISABLED',json.dumps(p.evaluate("""() => {const d=document.querySelector('#mb-action-dialog'),b=[...d.querySelectorAll('button')].find(x=>x.textContent==='Скасувати');const sheets=[...document.styleSheets].filter(s=>s.ownerNode?.id!=='mb-action-style'&&!s.disabled);b.focus();const before=document.activeElement===b;try{for(const s of sheets)s.disabled=true;b.focus();return {before,after:document.activeElement===b,tag:document.activeElement.tagName,sheets:sheets.length};}finally{for(const s of sheets)s.disabled=false;}}"""),ensure_ascii=False),flush=True)
            raise
        p.keyboard.press('Escape')
        p.wait_for_function("window.__mbDialogResult===false")
        assert modal.count()==0
        p.evaluate("""() => {const d=document.createElement('dialog');d.id='mb-test-parent';document.body.append(d);d.showModal();window.__mbDialogResult='pending';window.mbDialogs.confirm('Продовжити?').then(v=>window.__mbDialogResult=v);}""")
        modal.wait_for(state='visible')
        assert_compact_action_dialog(modal)
        modal.get_by_role('button',name='Продовжити',exact=True).click()
        p.wait_for_function("window.__mbDialogResult===true")
        assert p.locator('#mb-test-parent').evaluate('(d)=>d.open')
        p.evaluate("document.querySelector('#mb-test-parent').close();document.querySelector('#mb-test-parent').remove()")
        p.evaluate("""() => {window.__mbDialogResult='pending';window.mbDialogs.prompt('Назва','Попередня').then(v=>window.__mbDialogResult=v);}""")
        modal.wait_for(state='visible')
        modal.locator('input').fill('Нова назва')
        modal.get_by_role('button',name='Застосувати').click()
        p.wait_for_function("window.__mbDialogResult==='Нова назва'")
        p.evaluate("""() => {window.__mbDialogResult='pending';window.mbDialogs.alert('Тестове повідомлення').then(()=>window.__mbDialogResult='closed');}""")
        modal.wait_for(state='visible')
        modal.get_by_role('button',name='Гаразд').click()
        p.wait_for_function("window.__mbDialogResult==='closed'")
        print('PASS themed action dialogs',flush=True)
        # Shared lab mount observer preserves the full toolbar and restores removed controls.
        lab_ids=['mb422-algebra-demo','mb429-button','mb437-button','mb455-button',
                 'mb505-data','mb515-lab','mb585-formula','mb605-intersection']
        try:
            p.wait_for_function("(ids)=>ids.every(id=>document.querySelectorAll('#'+id).length===1)",arg=lab_ids,timeout=10000)
        except Exception:
            print('LAB MOUNT DIAGNOSTICS',json.dumps(p.evaluate("(ids)=>Object.fromEntries(ids.map(id=>[id,document.querySelectorAll('#'+id).length]))",['mb984-catalog-button','mb985-builder-button','mb987-algebra-button']+lab_ids),ensure_ascii=False),flush=True)
            print('BOARD STARTUP ERRORS',json.dumps(startup_errors,ensure_ascii=False),flush=True)
            raise
        p.evaluate("document.getElementById('mb605-intersection').remove()")
        p.locator('#mb605-intersection').wait_for(state='attached')
        p.evaluate("""() => {const x=document.createElement('div');document.body.append(x);x.textContent='Unrelated fixture';x.remove();}""")
        assert p.evaluate("(ids)=>ids.every(id=>document.querySelectorAll('#'+id).length===1)",lab_ids)
        assert not startup_errors, 'Board startup errors: '+json.dumps(startup_errors,ensure_ascii=False)
        print('PASS shared laboratory mounts and control restoration',flush=True)
        initial=p.evaluate('window.mb311RoomBoard.read()')
        ctx.close()
        # Isolated deployment URLs and missing configuration must not hide both controls.
        isolated=browser.new_context(viewport={'width':1280,'height':720},service_workers='block')
        outside=[]
        def isolated_route(r):
            if r.request.url.endswith('/rooms-config.js'):
                return r.fulfill(content_type='application/javascript',body='window.MB_ROOMS_CONFIG={endpoint:""};')
            if r.request.url.startswith(base):return r.continue_()
            outside.append(r.request.url.split('?')[0])
            return r.abort()
        isolated.route('**/*',isolated_route)
        offline=isolated.new_page()
        offline.goto(base+'/board.html',wait_until='domcontentloaded')
        offline.locator('#mb-livekit-open').click(timeout=6000)
        assert offline.locator('#mb310-rooms [data-video-unavailable]').is_visible()
        assert not offline.locator('#mb310-rooms [data-video-create]').is_visible()
        offline.locator('#mb310-rooms [data-dismiss]').click()
        offline.locator('#mb-teacher-menu-login').click()
        assert 'недоступний' in offline.locator('#mb310-rooms [data-teacher-status]').inner_text()
        assert not any('accounts.google.com' in url or '/api/rooms' in url for url in outside)
        isolated.close()
        print('PASS separate account/video menus without a room endpoint',flush=True)
        for role in ('owner','viewer','editor'):
            state={'role':role,'raw':initial,'rev':1,'writes':0,'video':[]}
            if role in ('owner','viewer'):
                opening=json.loads(initial)
                opening['pages']=[[],[]]
                opening['pi']=0
                state.update(raw=json.dumps(opening),present=1,view=dict(x=-100,y=270,w=800,h=480),views=[])
            ctx=browser.new_context(viewport={'width':1440,'height':900},service_workers='block')
            session={'room':ROOM,'token':TOKEN,'role':role,'expires':253402300799000,'endpoint':ORIGIN,'permanent':True,'access':'view' if role=='viewer' else 'edit','label':'Browser fixture'}
            if role=='owner':session['invite']='c'*64
            ctx.add_init_script("sessionStorage.setItem('mb310-room-session',"+json.dumps(json.dumps(session))+");window.WebSocket=undefined;")
            if role=='owner':
                # Synthetic authenticated teacher; no real Google login or network.
                teacher={'endpoint':ORIGIN,'teacherToken':'fixture-teacher-token','expires':253402300799000,'displayName':'Тестовий акаунт'}
                ctx.add_init_script("sessionStorage.setItem('mb-teacher-session-v1',"+json.dumps(json.dumps(teacher))+");")
            def policy():
                return dict(role=state['role'],mode='demo' if 'present' in state else 'edit',permanent=True,access='view' if state['role']=='viewer' else 'edit',canEdit=state['role']!='viewer',locks=[],presenterPage=state.get('present',0),presenterView=state.get('view'),driveBacked=True,driveRevision=state['rev'],drivePending=False)
            def route(r):
                url=r.request.url
                if url.endswith('/rooms-config.js'):
                    return r.fulfill(content_type='application/javascript',body="window.MB_ROOMS_CONFIG={endpoint:"+json.dumps(ORIGIN)+"};")
                if url.startswith(ORIGIN+'/api/rooms'):
                    h={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'content-type','Content-Type':'application/json'}
                    if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=h,body='')
                    d=r.request.post_data_json
                    a=d.get('action');response=policy()
                    if a=='status':response.update(members=[],progress=None)
                    elif a=='board-read':
                        response.update(revision=state['rev'],progress=None)
                        if d.get('known')!=state['rev']:response['raw']=state['raw']
                    elif a=='page-set':
                        assert role=='owner' and d['base']==state['rev']
                        state.update(view=d['view'],present=d['page'])
                        state['views'].append(d['view'])
                        response=policy()
                    elif a=='board-write':
                        if state['role']=='viewer':return r.fulfill(status=423,headers=h,body=json.dumps({'error':'Read only'}))
                        state['raw']=d['raw'];state['rev']+=1;state['writes']+=1;response={'revision':state['rev']}
                    elif a=='feedback-list':response={'revision':state['rev'],'threads':[]}
                    elif a=='video-state':
                        state['video'].append(a)
                        response={'configured':False,'active':False,'allowed':False,'owner':role=='owner','members':[],'generation':''}
                        if state.get('dock'):
                            response.update(configured=True,active=True,allowed=True,generation='local-dock',canShareScreen=role=='owner',boardDemo=True)
                            if role=='owner':
                                response['members']=[
                                    dict(id='d'*64,videoIdentity='other',number='Учасник 2',label='Сокіл · Учасник 2',alias='Сокіл',allowed=True,canEdit=False),
                                    dict(id='f'*64,videoIdentity='pupil',number='Учасник 1',label='Сокіл · Учасник 1',alias='Сокіл',allowed=True,canEdit=state.get('writing',False))]
                    elif a=='role-set' and state.get('dock'):
                        assert role=='owner' and d['id']=='f'*64
                        assert d['writeNow']==(d['role']=='editor')
                        state['writing']=d['writeNow']
                    elif a=='video-token' and state.get('dock'):
                        response=dict(url='ws://127.0.0.1:7880',generation='local-dock',token='local-dock')
                    elif a=='code-create':response={'code':'23456789ABCD','revoke':'d'*64,'expires':253402300799000,'rooms':1}
                    else:response={}
                    return r.fulfill(status=200,headers=h,body=json.dumps(response))
                if url.startswith(base):return r.continue_()
                return r.abort()
            ctx.route('**/*',route)
            p=ctx.new_page()
            errors=[]
            p.on('pageerror',lambda e:errors.append(str(e)))
            p.goto(base+'/board.html?mbWorkspace='+ROOM[:32]+'&mbOnlineRoom='+ROOM,wait_until='domcontentloaded')
            p.locator('#mb311-sync-badge').wait_for()
            p.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Збережено')",timeout=20000)
            if 'present' in state:
                p.wait_for_function("window.mb311RoomBoard.cursorView().page===1",timeout=10000)
                read_view='window.mb311RoomBoard.presentationView()'
                # The participant badge can change the canvas height after the first sync.
                # The teacher's canvas can grow downwards. Only the follower recentres on sync.
                first_view=p.wait_for_function("""follow=>{
                    const v=window.mb311RoomBoard.presentationView();
                    return v && Math.abs(v.x+100)<0.1 && (!follow || Math.abs(v.y-270)<0.1) &&
                           v.w>=799.9 && v.h>=479.9 && v;
                }""",arg=role=='viewer',timeout=10000).json_value()
                assert first_view['w']>=799.9 and first_view['h']>=479.9,first_view
                if role=='viewer':
                    p.set_viewport_size({'width':390,'height':844})
                    p.wait_for_function("()=>{const v=window.mb311RoomBoard.presentationView();return Math.abs(v.x+100)<.1&&Math.abs(v.y-270)<.1&&v.w>=799.9&&v.h>=479.9&&v.h>v.w}",timeout=10000)
                    p.set_viewport_size({'width':1440,'height':900})
                    p.wait_for_function("()=>{const v=window.mb311RoomBoard.presentationView();return Math.abs(v.x+100)<.1&&v.w>v.h}",timeout=10000)
                    menu=p.locator('#mb310-rooms')
                    open_room_settings(p)
                    menu.locator('[data-follow]').uncheck()
                    menu.locator('[data-dismiss]').click()
                    p.locator('#view-controls [data-view-zoom]').click()
                    own_view=p.evaluate(read_view)
                    assert own_view['x']>0,own_view
                    state.update(present=0,view=dict(x=351,y=-128,w=1050,h=650))
                    with p.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/api/rooms') and r.request.post_data_json.get('action')=='board-read',timeout=10000):
                        p.evaluate("window.dispatchEvent(new Event('resize'))")
                    assert p.evaluate(read_view)==own_view
                    assert p.evaluate('window.mb311RoomBoard.cursorView().page')==1
                    open_room_settings(p)
                    menu.locator('[data-follow]').check()
                    menu.locator('[data-dismiss]').click()
                    p.wait_for_function("window.mb311RoomBoard.cursorView().page===0&&Math.abs(window.mb311RoomBoard.presentationView().x-351)<.1",timeout=10000)
                    assert not state['views']
                else:
                    box=p.locator('#c').bounding_box()
                    p.mouse.move(box['x']+box['width']*.4,box['y']+box['height']*.4)
                    with p.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/api/rooms') and r.request.post_data_json.get('action')=='page-set' and r.request.post_data_json['view']['w']<first_view['w']-.1,timeout=12000):
                        p.mouse.wheel(0,-210)
                    assert state['views'][-1]==p.evaluate(read_view)
                print('PASS presentation viewport, '+role+' on resized canvas with independent zoom and no lesson writes',flush=True)
                assert state['writes']==0 and not state['video']
                del state['present']
                print('PASS automatic board presentation on '+role+' without capture or writes',flush=True)
            video=p.locator('#mb-livekit-open')
            video.wait_for(state='visible')
            assert p.locator('.bar > .top > #mb-livekit-open').count()==1
            assert p.locator('.bar > .top > #mb-livekit-open + #mb-teacher-menu-login').count()==1
            p.mouse.move(5,895)
            p.wait_for_function("getComputedStyle(document.querySelector('#mb-livekit-open')).backgroundColor==='rgb(101, 77, 181)'",timeout=5000)
            assert video.get_attribute('aria-label')=='Відеозв’язок MathBoard'
            assert video.get_attribute('title') is None, 'native tooltip must not cover board menus'
            assert not state['video'], 'Video must not be requested until the user opens the panel'
            # The room menu opens the same video panel, even for viewers.
            open_room_settings(p)
            meeting=p.locator('#mb310-rooms [data-room-video]')
            meeting.wait_for(state='visible')
            meeting.click()
            panel=p.locator('#mb-livekit-panel')
            panel.wait_for(state='visible')
            p.wait_for_function("document.querySelector('#mb-livekit-panel [data-status]').textContent.includes('не налаштовано')")
            assert not panel.locator('[data-start]').is_visible()
            panel.locator('[data-collapse]').click()
            assert panel.locator('[data-collapse]').get_attribute('aria-expanded')=='false'
            panel.locator('[data-collapse]').click()
            assert panel.locator('[data-collapse]').get_attribute('aria-expanded')=='true'
            panel.locator('[data-close]').click()
            panel.wait_for(state='detached')
            assert state['video']==['video-state'],state['video']
            state['video'].clear()
            if role=='owner':
                def video_in_bounds():
                    box=video.bounding_box()
                    assert box and box['x']>=0 and box['x']+box['width']<=p.viewport_size['width']+1,box
                    assert box['y']>=0 and box['y']+box['height']<=p.viewport_size['height']+1,box
                video_in_bounds()
                assert video.bounding_box()['x']<p.locator('#mb-teacher-menu-login').bounding_box()['x']
                for width,height in [(900,768),(390,844)]:
                    p.set_viewport_size({'width':width,'height':height})
                    if width<700:
                        p.wait_for_function("document.body.classList.contains('mb1708-mobile')")
                        p.locator('#mb1708-toolbar [data-menu]').click()
                        p.wait_for_function("document.body.classList.contains('mb1708-open')")
                    video.wait_for(state='visible')
                    assert not video.locator('span').is_visible()
                    video_in_bounds()
                    video.click()
                    panel=p.locator('#mb-livekit-panel')
                    panel.wait_for(state='visible')
                    p.wait_for_function("document.querySelector('#mb-livekit-panel [data-status]').textContent.includes('не налаштовано')")
                    assert not panel.locator('[data-start]').is_visible()
                    assert not panel.locator('video,audio').count()
                    assert not p.evaluate("document.body.classList.contains('mb1708-open')")
                    box=panel.bounding_box()
                    assert box and box['x']>=0 and box['x']+box['width']<=width+1 and box['y']+box['height']<=height+1,box
                    panel.locator('[data-close]').click()
                    panel.wait_for(state='detached')
                    assert video.get_attribute('aria-expanded')=='false'
                    print('PASS LiveKit toolbar '+str(width)+'x'+str(height),flush=True)
                assert state['video']==['video-state','video-state'],state['video']
                p.set_viewport_size({'width':1440,'height':900})
                p.wait_for_function("!document.body.classList.contains('mb1708-mobile')")
                video.wait_for(state='visible')
            # Use the actual board with synthetic participants. No media or external calls.
            if role in ('owner','viewer'):
                state['dock']=True
                p.evaluate("""() => {
                    window.LivekitClient={RoomEvent:{ActiveSpeakersChanged:'speaker'},Room:class{
                        constructor(){
                            this.remoteParticipants=new Map([['pupil',{identity:'pupil',name:'Учасник 1',trackPublications:new Map()}]]);
                            this.localParticipant={identity:'local',isCameraEnabled:false,isMicrophoneEnabled:false,
                              setCameraEnabled:async enabled=>{this.localParticipant.isCameraEnabled=enabled},
                              setMicrophoneEnabled:async enabled=>{this.localParticipant.isMicrophoneEnabled=enabled},
                              setScreenShareEnabled:async()=>{}};
                        }
                        on(name,f){if(name==='speaker')window.fixtureSpeaker=f}
                        async connect(){this.state='connected'}
                        async disconnect(){this.state='disconnected'}
                    }};
                }""")
                p.locator('#mb-livekit-open').click(timeout=5000)
                panel.locator('[data-join]').click(timeout=5000)
                panel.locator('[data-camera]').wait_for(state='visible',timeout=5000)
                p.evaluate("fixtureSpeaker([{identity:'pupil'}])")
                assert panel.locator('.mb-lk-tile[data-speaking]').count()==1
                if role=='owner':
                    target=panel.locator('.mb-lk-tile[data-speaking]')
                    target.locator('[data-board-write=editor]').click(timeout=4500)
                    target.locator('[data-board-write=viewer]').wait_for(timeout=5500)
                    assert state['writing'] and panel.locator('[data-board-row] [data-board-write=viewer]').count()==1
                    target.locator('[data-board-write=viewer]').click(timeout=4500)
                    target.locator('[data-board-write=editor]').wait_for(timeout=5500)
                    assert not state['writing'] and 'video-admit' not in state['video']
                    print('PASS video tile grants by identity despite identical aliases, no change to video admission',flush=True)
                else:
                    assert not panel.locator('[data-board-write]').count()
                def verify_dock(mini):
                    p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))')
                    result=p.evaluate("""() => {
                        const dock=document.querySelector('#mb-livekit-panel');
                        const d=dock.getBoundingClientRect(),canvas=document.querySelector('#c').getBoundingClientRect();
                        const elements=document.querySelectorAll('.bar button,#mb1708-toolbar button,#wrap button,#mb311-sync-badge,#mb-room-access,#mb-room-participant button,#mb-room-waiting');
                        const clashes=Array.from(elements).filter(b=>{
                            const r=b.getBoundingClientRect();
                            if(!r.width||!r.height||getComputedStyle(b).visibility==='hidden')return false;
                            const l=Math.max(d.left,r.left),t=Math.max(d.top,r.top);
                            const x=Math.min(d.right,r.right),y=Math.min(d.bottom,r.bottom);
                            if(x-l<1||y-t<1)return false;
                            return document.elementsFromPoint((x+l)/2,(y+t)/2).some(n=>n===b||b.contains(n));
                        }).map(b=>b.id||b.outerHTML.slice(0,64));
                        const unusable=Array.from(dock.querySelectorAll('header button,.mb-lk-controls button')).filter(b=>{
                            const r=b.getBoundingClientRect();
                            return r.width>0&&r.height>0&&!b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
                        }).map(b=>b.getAttribute('aria-label'));
                        return {viewport:[innerWidth,innerHeight],dock:[d.x,d.y,d.width,d.height],canvas:[canvas.x,canvas.y,canvas.width],clashes,unusable};
                    }""")
                    x,y,w,h=result['dock']
                    assert 0<=x<10 and w>0 and h>0 and y+h<=p.viewport_size['height']+1,result
                    assert x+w<=result['canvas'][0] and result['canvas'][2]>150,result
                    assert (w<=52)==mini and not result['clashes'] and not result['unusable'],result
                    return result['canvas'][2]
                for width,height in [(1440,900),(900,768),(768,1024),(390,844),(320,640),(844,390)]:
                    p.set_viewport_size(dict(width=width,height=height))
                    p.wait_for_timeout(320)
                    oldwidth=verify_dock(False)
                    panel.locator('[data-collapse]').click(timeout=4000)
                    assert verify_dock(True)>oldwidth
                    assert not p.locator('#mb-action-dialog[open]').count()
                    panel.locator('[data-collapse]').click(timeout=4000)
                p.set_viewport_size(dict(width=1440,height=900))
                p.wait_for_timeout(350)
                panel.locator('[data-close]').click()
                p.locator('#mb-action-dialog[open]').get_by_text('Скасувати',exact=True).click(timeout=4500)
                assert panel.locator('[data-camera]').is_visible()
                panel.locator('[data-close]').click()
                p.locator('#mb-action-dialog[open] .mb-action-primary').click(timeout=4500)
                panel.wait_for(state='detached',timeout=4000)
                assert p.evaluate("!document.body.classList.contains('mb-lk-docked') && document.querySelector('#c').getBoundingClientRect().left<20")
                del state['dock']
                print('PASS left video dock: expanded and compact controls clear board buttons at 6 sizes, '+role,flush=True)
            if role=='owner':
                p.locator('#mb-teacher-menu-login').wait_for(state='visible')
                p.locator('#mb-teacher-menu-login').click()
                p.locator('section[data-room-screen=auth]').wait_for(state='visible')
                # Meet must be a real account-service row, not a toolbar icon.
                menu=p.locator('#mb310-rooms')
                meet=menu.locator('[data-account-meet]')
                meet.wait_for(state='visible')
                assert meet.locator('span').inner_text()=='Google Meet'
                assert meet.locator('small').inner_text()=='Відкрити'
                assert meet.is_enabled()
                assert p.locator('#mb-meet-button').count()==0
                meet.click()
                p.locator('#mb-meet-dialog').wait_for(state='visible')
                assert not menu.is_visible()
                p.locator('#mb-meet-dialog [data-meet-close]').click()
                p.locator('#mb-meet-dialog').wait_for(state='detached')
                # Reopen account; Meet remains available without creating a top-row icon.
                p.locator('#mb-teacher-menu-login').click()
                meet.wait_for(state='visible')
                if menu.evaluate("(el)=>el.classList.contains('mb-teacher-dropdown')"):
                    p.keyboard.press('Escape')
                else:
                    menu.locator('[data-dismiss]').click()
                menu.wait_for(state='hidden')
            else:
                assert not p.locator('#mb-teacher-menu-login').is_visible()
            def draw():
                if state['role']!='viewer':
                    # Explicitly reproduce the reported simultaneous hand + pen state.
                    p.evaluate("window.mb19.getState().handMode || window.mb19.selectTool('hand')")
                    p.evaluate("window.mb19.selectTool('pen')")
                    assert p.evaluate("window.mb19.getState().tool==='pen'&&!window.mb19.getState().handMode")
                b=p.locator('#c').bounding_box()
                print('draw',role,state['role'],p.evaluate("({tool:window.mb19.getState(),active:document.activeElement?.tagName,badge:document.querySelector('#mb311-sync-badge')?.textContent,dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.id)})"),flush=True)
                x,y=b['x']+b['width']*.45,b['y']+b['height']*.45
                p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+85,y+40,steps=8);p.mouse.up()
            before=p.evaluate('JSON.parse(window.mb311RoomBoard.read()).pages.flat().length')
            draw()
            if role=='viewer':
                p.wait_for_timeout(300)
                assert p.evaluate('JSON.parse(window.mb311RoomBoard.read()).pages.flat().length')==before
                assert state['writes']==0
                state['role']='editor'
                p.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.startsWith('Спільне редагування')",timeout=10000)
                draw()
            p.wait_for_function('(before)=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().length>before',arg=before,timeout=10000)
            p.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Збережено')",timeout=10000)
            # The sync badge may still reflect the preceding revision; wait for the API write.
            def wait_for_saved(predicate):
                deadline=time.monotonic()+15
                while not predicate() and time.monotonic()<deadline:
                    p.wait_for_timeout(100)
                assert predicate(), (role,errors,state['writes'],p.locator('#mb311-sync-badge').inner_text(),p.evaluate('window.mb311RoomBoard.idle()'))
                p.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Збережено')",timeout=10000)
            wait_for_saved(lambda: state['writes']>0 and sum(map(len,json.loads(state['raw'])['pages']))>before)
            # Verify typed text via the real canvas text tool, not direct JSON mutation.
            p.evaluate("window.mb19.selectTool('text')")
            b=p.locator('#c').bounding_box();p.mouse.click(b['x']+b['width']*.60,b['y']+b['height']*.55)
            editor=p.locator('#mb698-rich-text')
            editor.wait_for(state='visible')
            p.wait_for_function("document.activeElement===document.querySelector('#mb698-rich-text')")
            writes_before_text=state['writes']
            p.keyboard.type('MathBoard test');p.keyboard.press('Enter');p.keyboard.type('Second line')
            assert editor.text_content()=='MathBoard test\nSecond line', (role,editor.text_content())
            p.keyboard.press('Control+Enter')
            editor.wait_for(state='hidden')
            expected='MathBoard test\nSecond line'
            p.wait_for_function("(expected)=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().some(item=>item.text===expected)",arg=expected,timeout=10000)
            wait_for_saved(lambda: state['writes']>writes_before_text and any(item.get('text')==expected for page in json.loads(state['raw'])['pages'] for item in page))
            print('PASS',role,'canvas editing/permission and Google button',flush=True)
            if role in ('viewer','editor'):
                if role=='viewer':
                    state['role']='viewer'
                    p.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.startsWith('Перегляд')",timeout=10000)
                # Leave the canvas, keeping the same participant session for re-entry.
                open_room_settings(p)
                p.locator('#mb310-rooms [data-personal]').click(timeout=7000)
                p.locator('#mb-action-dialog .mb-action-primary').click()
                p.wait_for_url(base+'/board.html',wait_until='domcontentloaded',timeout=15000)
                account=p.locator('#mb-teacher-menu-login')
                room_dialog=p.locator('#mb310-rooms')
                account.click(timeout=7000)
                assert room_dialog.get_attribute('data-room-screen')=='auth'
                assert not room_dialog.locator('[data-owner]').is_visible()
                p.keyboard.press('Escape')
                room_dialog.wait_for(state='hidden')
                video.click(timeout=7000)
                assert room_dialog.get_attribute('data-room-screen')=='video'
                assert not room_dialog.locator('[data-video-create]').is_visible()
                room_dialog.locator('[data-video-existing]').click()
                assert room_dialog.get_attribute('data-room-screen')=='active'
                assert not room_dialog.locator('[data-owner]').is_visible()
                room_dialog.locator('[data-board-enter]').click()
                p.locator('#mb-action-dialog .mb-action-primary').click(timeout=7000)
                p.wait_for_url('**/*mbOnlineRoom='+ROOM,wait_until='domcontentloaded',timeout=15000)
                video.wait_for(state='visible',timeout=7000)
                assert not account.is_visible()
                print('PASS return to both personal controls and re-enter the same room without owner rights',flush=True)
            ctx.close()
        # Two independent sessions. Access is granted by the owner, never by an invitation alone.
        guest_token='9'*64
        guest_id='8'*64
        join_code='23456789ABCD'
        access_state={'role':None,'joins':0,'invites':0,'revision':1,'mode':'demo','modes':[],'before_approval':0,'media':[],'allowed':False}
        lesson=json.loads(initial)
        lesson.update(pi=0,pages=[[],[],[]])
        lesson_raw=json.dumps(lesson)
        def access_route(r):
            url=r.request.url
            if url.split('?')[0]==base+'/board':
                return r.fulfill(content_type='text/html; charset=utf-8',path=str(ROOT/'board.html'))
            if url.endswith('/rooms-config.js'):
                return r.fulfill(content_type='application/javascript',body='window.MB_ROOMS_CONFIG={endpoint:'+json.dumps(ORIGIN)+'};')
            if not url.startswith(ORIGIN+'/api/rooms'):
                return r.continue_() if url.startswith(base) else r.abort()
            headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'content-type','Content-Type':'application/json'}
            if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=headers,body='')
            data=r.request.post_data_json
            action=data['action']
            owner=data.get('token')==TOKEN
            resp=dict(role='owner' if owner else access_state['role'],mode=access_state['mode'],locks=[],canEdit=owner)
            if owner:resp.update(pendingCount=int(access_state['role']=='pending'),meetingActive=True)
            if action in ('code-join','join'):
                if action=='code-join':
                    assert data['code']==join_code
                    access_state['joins']+=1
                    access_state['role']='pending'
                else:
                    assert data['room']==ROOM and data['token']=='c'*64
                    access_state['role']='viewer'
                resp=dict(room=ROOM,token=guest_token,role=access_state['role'],expires=253402300799000,kind='standard')
            elif action=='code-create':
                access_state['invites']+=1
                code=join_code if access_state['invites']==1 else 'K7M4X9P2R6T8'
                resp=dict(code=code,revoke='d'*64,expires=int(time.time()*1000)+1200000*access_state['invites'],rooms=1)
            elif action=='share-read':
                assert data['id']=='7'*64
                resp=dict(name='Дошка для перегляду',raw=lesson_raw)
            elif action=='status':
                assert data['token'] in (TOKEN,guest_token) and data['room']==ROOM
                resp.update(room=ROOM,members=[dict(id='f'*64,me=True,label='Власник',role='owner',online=True),
                    dict(id=guest_id,me=False,label='Учасник 1',role=access_state['role'],online=True)] if owner else [])
            elif action=='mode-set':
                assert owner and data['mode'] in ('edit','demo')
                access_state['mode']=resp['mode']=data['mode']
                access_state['modes'].append(data['mode'])
            elif action=='role-set':
                assert owner and data['id']==guest_id and data['role']=='viewer'
                access_state['role']=data['role']
            elif action=='board-read':
                assert data['room']==ROOM and data['token'] in (TOKEN,guest_token)
                if not owner and access_state['role']!='viewer':
                    access_state['before_approval']+=1
                    return r.fulfill(status=423,headers=headers,body='{}')
                resp.update(revision=access_state['revision'])
                if data.get('known')!=resp['revision']:resp['raw']=lesson_raw
            elif action.startswith('video-'):
                access_state['media'].append(action)
                assert owner and action in ('video-state','video-admit')
                if action=='video-admit':
                    assert data['id']==guest_id and data['generation']=='1'*64
                    access_state['allowed']=data['allowed']
                resp=dict(active=True,owner=True,configured=True,generation='1'*64,
                    members=[dict(id=guest_id,allowed=access_state['allowed'])] if access_state['role']=='viewer' else [])
            elif action=='feedback-list':resp=dict(revision=1,threads=[])
            else:resp={}
            return r.fulfill(status=200,headers=headers,body=json.dumps(resp))
        def access_context(width):
            ctx=browser.new_context(viewport=dict(width=width,height=844),service_workers='block')
            ctx.add_init_script('window.WebSocket=undefined;')
            ctx.route('**/*',access_route)
            return ctx
        pupil=access_context(390)
        g=pupil.new_page()
        g.goto(base+'/#'+join_code,wait_until='commit')
        g.wait_for_url(base+'/board**',wait_until='domcontentloaded',timeout=10000)
        g.locator('[data-pending-wait]').wait_for(state='visible',timeout=10000)
        assert access_state['joins']==1
        g.reload(wait_until='domcontentloaded')
        g.locator('[data-pending-wait]').wait_for(state='visible',timeout=10000)
        # Previously sent URLs in this same tab must not create a duplicate request.
        g.goto(base+'/board.html#mbcode='+join_code,wait_until='domcontentloaded')
        g.locator('[data-pending-wait]').wait_for(state='visible',timeout=10000)
        assert 'mbOnlineRoom' not in g.url and '#mbcode' not in g.url and access_state['joins']==1
        assert not g.locator('[data-board-enter]').is_visible()
        teacher=access_context(1440)
        owner_session=dict(room=ROOM,token=TOKEN,role='owner',expires=253402300799000,invite='c'*64,endpoint=ORIGIN)
        teacher.add_init_script("sessionStorage.setItem('mb310-room-session',"+json.dumps(json.dumps(owner_session))+");")
        h=teacher.new_page()
        room_url=base+'/board.html?mbWorkspace='+ROOM[:32]+'&mbOnlineRoom='+ROOM
        h.goto(room_url,wait_until='domcontentloaded')
        access=h.locator('#mb-room-access')
        access.locator('b').wait_for(state='visible',timeout=10000)
        assert access.locator('b').inner_text()=='1'
        assert access.locator('span').is_visible()
        h.set_viewport_size(dict(width=390,height=844))
        h.wait_for_timeout(350)
        assert not access.locator('span').is_visible()
        assert not h.evaluate("document.body.classList.contains('mb1708-open')")
        for selector in ['#mb-room-access','#mb311-sync-badge']:
            box=h.locator(selector).bounding_box()
            assert box and box['x']>=0 and box['x']+box['width']<=391,(selector,box)
        access.click(timeout=5000)
        quick=h.locator('#mb310-rooms[data-quick-access]')
        quick.locator('[data-waiting]').wait_for(state='visible',timeout=7000)
        assert quick.locator('[data-grant=editor]').is_visible() and quick.locator('[data-grant=reject]').is_visible()
        assert not quick.locator('[data-sync-tools]').is_visible()
        assert not quick.locator('[data-video-grant]').is_visible()
        h.wait_for_function("document.querySelector('#mb310-rooms[data-quick-access] input[data-link]').value===location.origin+'/#23456789ABCD'",timeout=6000)
        assert quick.locator('input[data-link]').input_value()==base+'/#'+join_code
        print('PASS new link in access panel and no repeat request on reload or old URL',flush=True)
        # Follow the same open invitation past expiry without delaying CI by twenty minutes.
        timer=quick.locator('[data-room-invite-status]')
        qr_button=quick.locator('[data-room-show-qr]')
        qr=quick.locator('[data-room-qr]')
        assert timer.is_visible() and 'Діє до' in timer.inner_text() and 'ще' in timer.inner_text()
        assert qr_button.is_visible() and qr_button.get_attribute('aria-expanded')=='false'
        assert not qr.is_visible() and not quick.locator('[data-room-manual]').is_visible()
        h.evaluate("""() => {
            const now=Date.now;window.inviteTimeOffset=0;Date.now=()=>now()+window.inviteTimeOffset;
            Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copiedInvite=value}}});
        }""")
        qr_button.click(timeout=5000)
        qr.locator('svg[role=img]').wait_for(state='visible',timeout=5000)
        assert qr_button.get_attribute('aria-expanded')=='true'
        assert qr.get_attribute('data-code')==join_code and quick.locator('[data-room-code-value]').input_value()=='2345-6789-ABCD'
        first_pattern=qr.locator('path').get_attribute('d')
        assert first_pattern and access_state['invites']==1
        for width in (320,390):
            h.set_viewport_size({'width':width,'height':844})
            assert quick.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            size=qr.locator('svg').bounding_box()
            assert size and size['width']>=170 and abs(size['width']-size['height'])<1 and 0<=size['x']<=width-size['width']+1,size
        h.evaluate('window.inviteTimeOffset=1160000')
        quick.locator('[data-room-invite-status][data-ending]').wait_for(timeout=4500)
        assert access_state['invites']==1
        h.evaluate('window.inviteTimeOffset=1205000')
        quick.locator('[data-room-qr][data-code=K7M4X9P2R6T8] svg').wait_for(state='visible',timeout=6000)
        assert qr.locator('path').get_attribute('d')!=first_pattern and qr_button.get_attribute('aria-expanded')=='true'
        assert quick.locator('[data-link]').input_value()==base+'/#K7M4X9P2R6T8'
        assert 'оновлено' in quick.locator('[data-room-invite-notice]').inner_text()
        assert timer.get_attribute('data-ending') is None
        quick.locator('[data-room-copy-code]').click(timeout=5000)
        h.wait_for_function("window.copiedInvite==='K7M4-X9P2-R6T8'",timeout=4000)
        quick.locator('[data-copy]').click(timeout=5000)
        h.wait_for_function("window.copiedInvite===location.origin+'/#K7M4X9P2R6T8'",timeout=4000)
        qr_button.click(timeout=5000)
        qr.wait_for(state='hidden',timeout=5000)
        assert qr_button.get_attribute('aria-expanded')=='false'
        assert access_state['invites']==2 and access_state['joins']==1 and quick.locator('[data-waiting]').is_visible()
        print('PASS mobile QR, countdown, renewal and clipboard without losing pending requests',flush=True)
        def verify_mode(mode):
            active=quick.locator('[data-set-mode="'+mode+'"][aria-pressed=true]')
            active.wait_for(state='visible',timeout=6000)
            assert quick.locator('[data-set-mode][aria-pressed=true]').count()==1
            assert active.locator('small').is_visible() and 'Увімкнено' in active.inner_text()
            assert not quick.locator('[data-set-mode][aria-pressed=false] small').is_visible()
            assert quick.locator('[data-mode-choices]').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            assert quick.locator('[data-mode-hint]').is_visible()
            # Compare both buttons in a single frame, including the moment the check mark changes.
            styles=quick.locator('[data-set-mode]').evaluate_all('''buttons=>Object.fromEntries(buttons.map(b=>{
                const css=getComputedStyle(b);
                return [b.getAttribute("aria-pressed"),{bg:css.backgroundColor, duration:css.transitionDuration}];
            }))''')
            assert styles['true']['bg']=='rgb(255, 226, 122)' and styles['true']['bg']!=styles['false']['bg'],styles
            assert all(style['duration']=='0s' for style in styles.values()),styles
        verify_mode('demo')
        assert 'кому ви дозволили' in quick.locator('[data-mode-hint]').inner_text()
        quick.locator('[data-set-mode=demo]').click(timeout=5000)
        assert not access_state['modes']
        assert access_state['before_approval']==0 and access_state['role']=='pending'
        quick.locator('[data-grant=viewer]').click(timeout=6000)
        g.wait_for_url(room_url,wait_until='domcontentloaded',timeout=15000)
        def verify_canvas(page):
            page.wait_for_function("window.mb311RoomBoard && JSON.parse(window.mb311RoomBoard.read()).pages.length===3",timeout=15000)
            assert not page.locator('#mb310-rooms[open],#mb-action-dialog[open],#mb-room-access').count()
            assert guest_token not in page.url and join_code not in page.url
        verify_canvas(g)
        assert access_state['before_approval']==0 and access_state['joins']==1
        g.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.startsWith('Демонстрація')",timeout=7000)
        quick.locator('[data-set-mode=edit]').click(timeout=6000)
        verify_mode('edit')
        assert 'дозволили редагування' in quick.locator('[data-mode-hint]').inner_text()
        g.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.startsWith('Перегляд')",timeout=7000)
        assert access_state['role']=='viewer'
        quick.locator('[data-set-mode=demo]').click(timeout=6000)
        verify_mode('demo')
        assert access_state['modes']==['edit','demo']
        print('PASS current mode, on-board indication, viewer still read-only in editing mode',flush=True)
        assert not access_state['allowed'] and set(access_state['media'])=={'video-state'}
        quick.locator('[data-video-grant=true]').click(timeout=6000)
        quick.locator('[data-video-grant=false]').wait_for(timeout=6000)
        assert access_state['allowed'] and access_state['media'].count('video-admit')==1
        h.keyboard.press('Escape')
        quick.wait_for(state='hidden',timeout=5000)
        assert not access.locator('b').is_visible()
        access.click(timeout=5000)
        qr_button.wait_for(state='visible',timeout=5000)
        assert qr_button.get_attribute('aria-expanded')=='false' and not qr.is_visible()
        assert quick.locator('[data-link]').input_value()==base+'/#K7M4X9P2R6T8' and access_state['invites']==2
        verify_mode('demo')
        teacher.close()
        g.wait_for_function("sessionStorage.getItem('mb311-opened:'+'a'.repeat(64))?.startsWith('1-')",timeout=6000)
        pupil.set_offline(True)
        g.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Офлайн')",timeout=5000)
        pupil.set_offline(False)
        g.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Збережено')",timeout=8000)
        g.goto('about:blank')
        lesson['pages'].append([])
        lesson_raw=json.dumps(lesson)
        access_state['revision']=2
        g.goto(room_url,wait_until='domcontentloaded')
        try:
            g.wait_for_function("window.mb311RoomBoard && JSON.parse(window.mb311RoomBoard.read()).pages.length===4",timeout=12000)
        except Exception:
            print('Return to room',g.locator('#mb311-sync-badge').inner_text(),g.evaluate("JSON.parse(window.mb311RoomBoard.read()).pages.length"),flush=True)
            raise
        assert access_state['joins']==1 and 'Конфлікт' not in g.locator('#mb311-sync-badge').inner_text()
        pupil.close()
        lesson['pages'].pop()
        lesson_raw=json.dumps(lesson)
        access_state['revision']=1
        print('PASS short and legacy links, reload without duplicate, clear mode switch and safe reconnect',flush=True)
        print('PASS mobile owner grant, automatic code request and exact canvas after approval, separate video admission',flush=True)
        direct=access_context(900)
        g=direct.new_page()
        g.goto(base+'/board.html#mbroom='+ROOM+'.'+'c'*64,wait_until='domcontentloaded')
        g.wait_for_url(room_url,wait_until='domcontentloaded',timeout=15000)
        verify_canvas(g)
        direct.close()
        copies=access_context(900)
        g=copies.new_page()
        copy_url=base+'/board.html?mbWorkspace='+'7'*32+'&mbSharedCopy=1'
        g.goto(copy_url+'#mbshare='+'7'*64+'.'+'6'*184,wait_until='domcontentloaded')
        verify_canvas(g)
        assert g.url==copy_url
        copies.close()
        print('PASS authorized viewer and new permanent copy open without additional clicks',flush=True)
        # Two browser sessions and the actual Worker. Only storage and transport are local.
        with subprocess.Popen(['node',str(ROOT.parent/'tests'/'room-browser-api.mjs')],
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding='utf-8') as api:
            def exchange(data):
                api.stdin.write(json.dumps(data)+'\n')
                api.stdin.flush()
                return json.loads(api.stdout.readline())
            def checked_call(**data):
                result=exchange(data)
                assert result['status'] in (200,201),(data['action'],result['status'])
                return result['body']
            room=checked_call(action='create',mode='demo')
            auth=dict(room=room['room'],token=room['token'])
            checked_call(action='board-write',**auth,raw=json.dumps(dict(pi=0,pages=[[],[]],imgs={})),base=0)
            def actual_route(r):
                url=r.request.url
                if url.endswith('/rooms-config.js'):
                    return r.fulfill(content_type='application/javascript',body='window.MB_ROOMS_CONFIG={endpoint:'+json.dumps(ORIGIN)+'};')
                if url.split('?')[0]==base+'/board':
                    return r.fulfill(content_type='text/html; charset=utf-8',path=str(ROOT/'board.html'))
                if url.startswith(ORIGIN+'/api/rooms'):
                    headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'content-type','Content-Type':'application/json'}
                    if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=headers,body='')
                    result=exchange(r.request.post_data_json)
                    return r.fulfill(status=result['status'],headers=headers,body=json.dumps(result['body']))
                return r.continue_() if url.startswith(base) else r.abort()
            def actual_context(width):
                ctx=browser.new_context(viewport=dict(width=width,height=880),has_touch=width<500,service_workers='block')
                ctx.add_init_script('window.WebSocket=undefined;')
                ctx.route('**/*',actual_route)
                return ctx
            host_ctx=actual_context(390)
            host_ctx.add_init_script("sessionStorage.setItem('mb310-room-session',"+json.dumps(json.dumps(dict(**room,endpoint=ORIGIN)))+");")
            pupil_ctx=actual_context(1366)
            host=host_ctx.new_page()
            student=pupil_ctx.new_page()
            rid=room['room']
            workspace='?mbWorkspace='+rid[:32]+'&mbOnlineRoom='+rid
            host.goto(base+'/board.html'+workspace,wait_until='domcontentloaded')
            host.wait_for_function("document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')",timeout=12000)
            host.locator('#mb-room-access').click(timeout=6000)
            panel=host.locator('#mb310-rooms[data-quick-access]')
            host.wait_for_function("document.querySelector('#mb310-rooms input[data-link]')?.value.includes('/#')",timeout=6000)
            invitation=panel.locator('[data-link]').input_value()
            assert 'одразу' in panel.locator('[data-room-entry-hint]').inner_text()
            host.keyboard.press('Escape')
            student.goto(invitation,wait_until='commit')
            student.wait_for_url(base+'/board'+workspace,wait_until='domcontentloaded',timeout=12000)
            student.wait_for_function("window.mb311RoomBoard && JSON.parse(mb311RoomBoard.read()).pages.length===2",timeout=10000)
            assert not student.locator('#mb310-rooms[open]').count() and not host.locator('#mb-room-waiting').count()
            def feedback(text):
                student.wait_for_function("text=>document.querySelector('#mb-room-write-feedback')?.textContent.includes(text)",arg=text,timeout=8000)
                note=student.locator('#mb-room-write-feedback')
                assert note.is_visible() and note.get_attribute('role')=='status'
                assert note.evaluate("n=>getComputedStyle(n).pointerEvents==='none' && n.getBoundingClientRect().left>=0")
            assert student.locator('#mb-room-write-feedback').text_content()==''
            assert not student.locator('[data-cursor-options]').is_visible()
            def student_stroke(offset=0):
                box=student.locator('#c').bounding_box()
                x=box['x']+box['width']*.37
                y=box['y']+box['height']*.45+offset
                student.mouse.move(x,y)
                student.mouse.down()
                student.mouse.move(x+90,y+38,steps=9)
                student.mouse.up()
            items="JSON.parse(mb311RoomBoard.read()).pages.flat().length"
            student_stroke()
            assert student.evaluate(items)==0
            student.locator('[data-ask-write]').click(timeout=5000)
            form=student.locator('#mb310-rooms [data-self]')
            form.locator('[data-alias]').fill('Сокіл')
            form.locator('[data-request-write]').click(timeout=6000)
            student.locator('#mb310-rooms').wait_for(state='hidden',timeout=5000)
            feedback('Запит надіслано вчителю')
            waiting=host.locator('#mb-room-waiting')
            waiting.wait_for(state='visible',timeout=8000)
            assert 'редагування' in waiting.inner_text() and '(1)' in waiting.inner_text() and 'Сокіл' not in waiting.inner_text()
            waiting.click(timeout=5000)
            row=panel.locator('[data-members] [data-waiting]')
            row.wait_for(state='visible',timeout=6000)
            assert 'Сокіл' in row.inner_text() and 'Учасник 1' in row.inner_text()
            row.locator('[data-grant=editor]').click(timeout=5000)
            panel.locator('[data-waiting]').wait_for(state='detached',timeout=6000)
            assert panel.locator('[data-set-mode=demo]').get_attribute('aria-pressed')=='true'
            host.keyboard.press('Escape')
            assert not waiting.count()
            student.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Можна писати')",timeout=8000)
            feedback('Тепер ви можете писати')
            student.evaluate("mb19.selectTool('pen')")
            student_stroke()
            student.wait_for_function(items+'>0',timeout=5000)
            host.wait_for_function(items+'>0',timeout=12000)
            count=host.evaluate(items)
            assert count==student.evaluate(items)
            host.locator('#mb-room-access').click(timeout=5000)
            panel.locator('[data-members] [data-grant=viewer]').click(timeout=6000)
            student.wait_for_function("document.querySelector('#mb311-sync-badge').textContent.includes('Перегляд')",timeout=8000)
            feedback('Редагування завершено')
            student_stroke(90)
            assert student.evaluate(items)==count
            host.keyboard.press('Escape')
            def toggle_request():
                student.locator('[data-ask-write]').click(timeout=5000)
                form.locator('[data-request-write]').click(timeout=6000)
                student.locator('#mb310-rooms').wait_for(state='hidden',timeout=5000)
            toggle_request()
            feedback('Запит надіслано вчителю')
            waiting.click(timeout=9000)
            row.locator('[data-grant=viewer]').click(timeout=6000)
            panel.locator('[data-waiting]').wait_for(state='detached',timeout=6000)
            feedback('Учитель залишив лише перегляд')
            assert student.evaluate(items)==count
            toggle_request()
            feedback('Запит надіслано вчителю')
            toggle_request()
            feedback('Ви скасували запит')
            current=checked_call(action='status',**auth)
            assert current['mode']=='demo' and current['pendingCount']==0
            print('PASS pupil feedback for grant, revocation, decline and cancellation',flush=True)

            # Feed transient cursor events to the real renderer, without opening network sockets.
            names=panel.locator('[data-cursor-names]')
            assert names.is_visible() and names.is_checked()
            host.evaluate("""() => {
              window.WebSocket=class {
                constructor(){window.fixtureSocket=this;this.readyState=1}
                close(){this.readyState=3}
                send(){}
              };
              dispatchEvent(new Event('online'));
            }""")
            host.wait_for_function("window.fixtureSocket?.onmessage!==undefined",timeout=6000)
            revision=checked_call(action='board-read',**auth)['revision']
            result=host.evaluate("""revision => {
              const emit=msg=>fixtureSocket.onmessage({data:JSON.stringify(msg)});
              emit({type:'ready'});
              const cv=document.querySelector('#c'),r=cv.getBoundingClientRect();
              const point=mb311RoomBoard.cursorAt({target:cv,clientX:r.x+r.width/4,clientY:r.y+r.height/3});
              const move=alias=>emit({type:'cursor',id:'e'.repeat(64),...point,revision,label:'Учасник 1',alias});
              move('Сокіл');
              const alias=document.querySelector('#mb312-cursors [data-cursor-alias]');
              const label=document.querySelector('#mb312-cursors [data-cursor-label]');
              const show=()=>getComputedStyle(alias).display==='none'?'':alias.textContent;
              const check=document.querySelector('[data-cursor-names]');
              const states=[show(),label.textContent];
              check.click();states.push(show());check.click();
              const video=document.createElement('section');video.id='mb-livekit-panel';
              video.setAttribute('data-starting-share','');document.body.append(video);states.push(show());
              video.innerHTML='<button data-share aria-pressed="true"></button>';
              video.removeAttribute('data-starting-share');states.push(show());
              video.remove();states.push(show());move('Мрія');states.push(show());move('');states.push(show());
              return states;
            }""",revision)
            assert result==['Сокіл','Учасник 1','','','','Сокіл','Мрія',''],result
            print('PASS owner cursor labels, projector switch and screen share masking',flush=True)
            host.keyboard.press('Escape')
            host.set_viewport_size(dict(width=1366,height=870))
            host.wait_for_function("!document.body.classList.contains('mb1708-mobile')")
            second=checked_call(action='join',room=rid,token=room['invite'])
            # The roster works independently from video and targets only the chosen member.
            host.locator('#mb669-menu .mb670-service').click()
            roster=host.locator('#mb-room-panel')
            member=roster.locator('[data-member]').filter(has_text='Сокіл')
            member.wait_for(timeout=6500)
            assert roster.locator('[data-member]').count()==2
            assert not host.locator('#mb-livekit-panel').count()
            def check_room_space():
                host.wait_for_function("""() => {
                  const p=document.querySelector('#mb-room-panel'),r=p.getBoundingClientRect();
                  return r.right<=document.querySelector('#c').getBoundingClientRect().left+1 &&
                    r.bottom<=innerHeight && p.scrollWidth<=p.clientWidth+1 &&
                    document.querySelector('#mb311-sync-badge').getBoundingClientRect().left>=r.right &&
                    [...document.querySelectorAll('#view-controls,#mb18-page-pill')].every(b=>b.scrollWidth<=b.clientWidth+1) &&
                    ![...p.querySelectorAll('button')].some(b=>b.getBoundingClientRect().right>r.right+1);
                }""",timeout=5000)
            check_room_space()
            roster.locator('[data-collapse]').click()
            assert not member.is_visible() and roster.bounding_box()['width']<=52
            roster.locator('[data-collapse]').click()
            member.locator('[data-grant=editor]').click(timeout=5000)
            feedback('Тепер ви можете писати')
            assert not checked_call(action='board-read',room=rid,token=second['token'])['canEdit']
            assert not checked_call(action='status',**auth)['meetingActive']
            # Quick lesson modes reuse the actual Worker's demo/edit and per-member grants.
            mode_group=roster.locator('[data-lesson-modes]')
            assert 'завжди можете редагувати' in mode_group.locator('[data-teacher-edit-note]').inner_text()
            def active_mode(mode):
                mode_group.locator('[data-lesson-mode="'+mode+'"][aria-pressed=true]').wait_for(timeout=8500)
                assert mode_group.locator('[data-lesson-mode][aria-pressed=true]').count()==1
                owner_policy=checked_call(action='board-read',**auth)
                assert owner_policy['role']=='owner' and owner_policy['canEdit'] and owner_policy['editScope'] is None
            def choose_pupil(label):
                mode_group.locator('[data-lesson-mode=student]').click(timeout=5000)
                mode_group.locator('[data-lesson-student]').select_option(label=label)
                mode_group.locator('[data-lesson-apply]').click(timeout=5000)
                active_mode('student')
            def can_write(token):
                return checked_call(action='board-read',room=rid,token=token)['canEdit']
            first_label=next(m['label'] for m in checked_call(action='status',**auth)['members'] if m.get('alias')=='Сокіл')
            second_label=next(m['label'] for m in checked_call(action='status',**auth)['members'] if m['role']!='owner' and m['label']!=first_label)
            first_token=json.loads(student.evaluate("sessionStorage.getItem('mb310-room-session')"))['token']
            active_mode('student')
            mode_group.locator('[data-lesson-mode=explain]').click(timeout=5000)
            active_mode('explain')
            assert not can_write(first_token) and not can_write(second['token'])
            choose_pupil(second_label)
            assert not can_write(first_token) and can_write(second['token'])
            mode_group.locator('[data-lesson-mode=together]').click(timeout=5000)
            active_mode('together')
            assert can_write(first_token) and can_write(second['token'])
            choose_pupil(first_label)
            assert can_write(first_token) and not can_write(second['token'])
            # Restore the second pupil's original viewer role for remaining scenarios.
            second_id=next(m['id'] for m in checked_call(action='status',**auth)['members'] if m['label']==second_label)
            checked_call(action='role-set',**auth,id=second_id,role='viewer')
            print('PASS three compact lesson modes: explain, exclusive pupil, together',flush=True)
            # Scope controls are shown only by a supporting Worker and only to the teacher.
            def pupil_policy():return checked_call(action='status',room=rid,token=first_token)
            def open_scope():member.locator('[data-scope-menu]').click(timeout=6000)
            open_scope()
            member.locator('[data-scope-page]').click(timeout=6000)
            member.locator('[data-scope-summary]').filter(has_text='Сторінка').wait_for(timeout=9000)
            assert pupil_policy()['editScope']['kind']=='page' and pupil_policy()['canEdit']
            student.locator('#mb-edit-scope-overlay').wait_for(state='visible',timeout=9000)
            open_scope()
            member.locator('[data-scope-zone]').click(timeout=6000)
            overlay=host.locator('#mb-room-zone-select')
            overlay.wait_for(state='visible',timeout=5000)
            box=overlay.bounding_box()
            host.mouse.move(box['x']+box['width']*.25,box['y']+box['height']*.25)
            host.mouse.down()
            host.mouse.move(box['x']+box['width']*.70,box['y']+box['height']*.70,steps=9)
            host.mouse.up()
            member.locator('[data-scope-summary]').filter(has_text='Зона').wait_for(timeout=9000)
            scope=pupil_policy()['editScope']
            assert scope['kind']=='zone' and scope['rect']['w']>10 and scope['rect']['h']>10
            assert not can_write(second['token'])
            # The teacher can still draw even outside the pupil's rectangle.
            assert can_write(auth['token'])
            assert host.evaluate("mb314RoomLocks.size")==0
            assert not host.locator('#mb-edit-scope-overlay').is_visible()
            before=host.evaluate(items)
            host.evaluate("mb19.selectTool('pen')")
            canvas_box=host.locator('#c').bounding_box()
            x=canvas_box['x']+canvas_box['width']*.85
            y=canvas_box['y']+canvas_box['height']*.18
            host.mouse.move(x,y)
            host.mouse.down()
            host.mouse.move(x+28,y+24,steps=6)
            host.mouse.up()
            host.wait_for_function(items+'=='+str(before+1),timeout=5000)
            student.wait_for_function(items+'=='+str(before+1),timeout=12000)
            assert len([o for page in json.loads(checked_call(action='board-read',**auth)['raw'])['pages'] for o in page])==before+1
            host.keyboard.press('Control+z')
            host.wait_for_function(items+'=='+str(before),timeout=5000)
            student.wait_for_function(items+'=='+str(before),timeout=12000)
            print('PASS teacher keeps working outside assigned pupil zone',flush=True)
            open_scope()
            member.locator('[data-scope-full]').click(timeout=6000)
            member.locator('[data-scope-summary]').wait_for(state='detached',timeout=9000)
            assert pupil_policy()['editScope'] is None and pupil_policy()['canEdit']
            student.locator('#mb-edit-scope-overlay').wait_for(state='hidden',timeout=9000)
            print('PASS page and drawn-zone permission controls, pupil overlay, explicit full-board restore',flush=True)
            # Saved task zones are created once, then assigned from the same roster.
            tasks=roster.locator('[data-zone-tasks]')
            tasks.locator('summary').click(timeout=5000)
            tasks.locator('[data-zone-title]').fill('Рівняння № 1')
            tasks.locator('[data-zone-create]').click(timeout=5000)
            overlay.wait_for(state='visible',timeout=5000)
            box=overlay.bounding_box()
            host.mouse.move(box['x']+box['width']*.25,box['y']+box['height']*.25)
            host.mouse.down()
            host.mouse.move(box['x']+box['width']*.70,box['y']+box['height']*.70,steps=9)
            host.mouse.up()
            task_row=tasks.locator('[data-task-zone]').filter(has_text='Рівняння № 1')
            task_row.wait_for(timeout=9000)
            task_id=task_row.get_attribute('data-task-zone')
            task_row.locator('[data-zone-show]').click(timeout=5000)
            host.locator('#mb-edit-scope-overlay').filter(has_text='Рівняння № 1').wait_for(state='visible',timeout=5000)
            open_scope()
            member.locator('[data-zone-assign="'+task_id+'"]').click(timeout=6000)
            member.locator('[data-scope-summary]').filter(has_text='Рівняння № 1').wait_for(timeout=9000)
            assert pupil_policy()['editScope']['taskId']==task_id
            student.locator('#mb-edit-scope-overlay').filter(has_text='Рівняння № 1').wait_for(state='visible',timeout=9000)
            # Ordinary vector must be writable inside the named rectangle, via real canvas events.
            assert pupil_policy()['scopeGeometrySupport']
            before=student.evaluate(items)
            student.evaluate("mb19.selectTool('arrow')")
            zone_box=student.locator('#mb-edit-scope-overlay>div').bounding_box()
            canvas_box=student.locator('#c').bounding_box()
            left=max(zone_box['x'],canvas_box['x']);right=min(zone_box['x']+zone_box['width'],canvas_box['x']+canvas_box['width'])
            top=max(zone_box['y'],canvas_box['y']);bottom=min(zone_box['y']+zone_box['height'],canvas_box['y']+canvas_box['height'])
            assert right-left>70 and bottom-top>70
            x=left+(right-left)*.43;y=top+(bottom-top)*.43
            student.mouse.move(x,y);student.mouse.down()
            student.mouse.move(x+min(35,(right-left)*.13),y+min(25,(bottom-top)*.13),steps=6);student.mouse.up()
            student.wait_for_function(items+'=='+str(before+1),timeout=5000)
            host.wait_for_function(items+'=='+str(before+1),timeout=12000)
            assert student.evaluate("JSON.parse(mb311RoomBoard.read()).pages.flat().some(o=>o.type==='arrow')")
            assert 'arrow' in [o['type'] for page in json.loads(checked_call(action='board-read',**auth)['raw'])['pages'] for o in page]
            done=student.locator('[data-zone-done]')
            done.click(timeout=6000)
            try:
                student.wait_for_function("document.querySelector('[data-zone-done]')?.textContent.includes('Готово ✓')",timeout=8500)
            except Exception:
                print('TASK COMPLETION DEBUG',student.locator('#mb-room-write-feedback').text_content(),pupil_policy(),flush=True)
                raise
            member.locator('[data-zone-return]').wait_for(timeout=9000)
            assert pupil_policy()['editScope']['taskDone']
            member.locator('[data-zone-return]').click(timeout=6000)
            member.locator('[data-zone-return]').wait_for(state='detached',timeout=9000)
            assert not pupil_policy()['editScope']['taskDone']
            student.evaluate("mb19.selectTool('select')")
            student.locator('#c').focus()
            student.keyboard.press('Control+z')
            student.wait_for_function(items+'=='+str(before),timeout=5000)
            host.wait_for_function(items+'=='+str(before),timeout=12000)
            task_row.locator('[data-zone-delete]').click(timeout=6000)
            remove_dialog=host.get_by_role('dialog',name='Підтвердження видалення')
            assert 'Рівняння № 1' in remove_dialog.inner_text(timeout=5000)
            remove_dialog.get_by_role('button',name='Скасувати',exact=True).click(timeout=5000)
            assert task_row.is_visible() and pupil_policy()['editScope']['taskId']==task_id
            task_row.locator('[data-zone-delete]').click(timeout=6000)
            remove_dialog.get_by_role('button',name='Підтвердити',exact=True).click(timeout=5000)
            task_row.wait_for(state='detached',timeout=9000)
            assert not pupil_policy()['canEdit'] and pupil_policy()['editScope']['invalid']
            open_scope()
            member.locator('[data-scope-full]').click(timeout=6000)
            member.locator('[data-scope-summary]').wait_for(state='detached',timeout=9000)
            student.locator('#mb-edit-scope-overlay').wait_for(state='hidden',timeout=9000)
            tasks.locator('summary').click(timeout=5000)
            print('PASS saved named exercise zone, assignment, completion, return and revocation',flush=True)
            student.locator('#mb669-menu .mb670-service').click()
            student.locator('#mb-room-panel [data-member]').first.wait_for(timeout=6500)
            assert not student.locator('#mb-room-panel [data-grant]').count()
            assert not student.locator('#mb-room-panel [data-lesson-modes]').is_visible()
            student.locator('#mb-room-panel [data-close]').click()
            host.set_viewport_size(dict(width=390,height=844))
            host.wait_for_function("document.body.classList.contains('mb1708-mobile')")
            check_room_space()
            roster.locator('[data-close]').click()
            host.locator('#mb1708-toolbar [data-menu]').click()
            host.locator('#mb669-menu .mb670-service').click()
            member.wait_for(timeout=6500)
            assert not host.evaluate("document.body.classList.contains('mb1708-open')")
            check_room_space()
            roster.locator('[data-close]').click()
            # A newly drawn stroke should remain under the finger after switching to Select.
            for w,h in ((768,1024),(1024,768)):
                host.set_viewport_size(dict(width=w,height=h))
                host.wait_for_function("!document.body.classList.contains('mb1708-mobile')")
                positions=[]
                for label in ('Олівець','Вибір'):
                    host.locator('#mb669-ribbon').get_by_role('button',name=label,exact=True).tap(timeout=5000)
                    host.locator('#mb673-size input').wait_for(state='visible' if label=='Олівець' else 'hidden',timeout=4000)
                    assert host.locator('#mb669-ribbon').evaluate('''r=>{
                       const tools=Array.from(r.querySelectorAll('.mb669-tool'));
                       const top=tools[0].getBoundingClientRect().top;
                       return r.scrollWidth<=r.clientWidth+1&&tools.every(b=>{
                          const box=b.getBoundingClientRect();
                          return Math.abs(box.top-top)<1&&b.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
                       });
                    }'''),w
                    positions.append(host.locator('#c').bounding_box()['y'])
                assert abs(positions[0]-positions[1])<1,(w,positions)
            print('PASS tablet toolbar stays on one row without shifting the canvas in either orientation',flush=True)
            host.set_viewport_size(dict(width=1366,height=870))
            host.wait_for_function("!document.body.classList.contains('mb1708-mobile')")
            print('PASS collaboration roster, responsive canvas, viewer permissions and individual grant without video',flush=True)

            # Context menu locks are enforced by the actual Worker, even for an editor.
            obj=host.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0][0]")
            oid=obj['_id']
            menu=host.locator('#mb19-canvas-menu')
            def stroke_center(page):
                return page.evaluate("""() => {
                  const it=JSON.parse(mb311RoomBoard.read()).pages[0][0],p=it.pts[Math.floor(it.pts.length/2)];
                  const r=mb311RoomBoard.cursorView(),q=mb311RoomBoard.cursorProject({...p,page:0});
                  return [q.x+r.left,q.y+r.top];
                }""")
            def object_click(button='right'):
                host.mouse.click(*stroke_center(host),button=button)
            # Leave the pupil's menu open when the teacher locks the selected stroke.
            student.evaluate("mb19.selectTool('select')")
            sx,sy=stroke_center(student)
            student.mouse.click(sx,sy,button='right')
            student_menu=student.locator('#mb19-canvas-menu')
            assert student_menu.get_by_text('Видалити',exact=True).is_visible()
            assert 'для учнів' not in student_menu.inner_text()
            host.evaluate("mb19.selectTool('select')")
            object_click()
            assert menu.get_by_text('Закріпити',exact=True).is_visible()
            menu.get_by_text('Заблокувати для учнів',exact=True).click(timeout=4500)
            host.wait_for_function("id=>mbRoomObjectAccess.state(id)===true",arg=oid,timeout=8000)
            student.wait_for_function("id=>mb314RoomLocks.has(id)",arg=oid,timeout=8000)
            assert student.evaluate("id=>mbRoomObjectAccess.state(id)",oid) is None
            student_menu.wait_for(state='hidden',timeout=4000)
            student.locator('#mb314-lock-overlay span').first.wait_for(timeout=4000)
            # Local shortcuts and eraser must leave this pupil's own, now protected ink intact.
            saved=student.evaluate("mb311RoomBoard.read()")
            student.locator('#c').focus()
            student.keyboard.press('Control+z')
            assert student.evaluate("mb311RoomBoard.read()")==saved
            student.keyboard.press('Delete')
            student.evaluate("mb19.selectTool('eraser')")
            def erase_between(x,y,end):
                student.mouse.move(x,y)
                student.mouse.down()
                student.mouse.move(x,end,steps=8)
                student.mouse.up()
            sx,sy=stroke_center(student)
            erase_between(sx,sy-14,sy+14)
            assert student.evaluate("mb311RoomBoard.read()")==saved
            student_auth=student.evaluate("()=>{const {room,token}=JSON.parse(sessionStorage.getItem('mb310-room-session'));return {room,token}}")
            state=checked_call(action='board-read',**student_auth)
            assert state['canEdit'] and state['locks']==[oid]
            assert exchange(dict(action='lock-set',id=oid,locked=False,base=state['revision'],**student_auth))['status']==403
            altered=json.loads(state['raw'])
            altered['pages'][0][0]['color']='#334455'
            for change in ('edit','delete'):
                if change=='delete':altered['pages'][0].pop(0)
                response=exchange(dict(action='board-write',base=state['revision'],raw=json.dumps(altered),**student_auth))
                assert response['status']==423 and response['body']['error']=='Locked object',response['status']
            # A single eraser stroke can cross both locked and editable ink.
            student.evaluate("mb19.selectTool('pen')")
            sx,sy=stroke_center(student)
            student.mouse.move(sx-36,sy+60)
            student.mouse.down()
            student.mouse.move(sx+36,sy+60,steps=6)
            student.mouse.up()
            student.evaluate("mb19.selectTool('eraser')")
            def ink_sample(x,y):
                return student.locator('#c').evaluate('''(cv,[x,y])=>{
                    const r=cv.getBoundingClientRect();
                    return Array.from(cv.getContext('2d').getImageData(
                        Math.floor((x-r.left)*cv.width/r.width)-2,
                        Math.floor((y-r.top)*cv.height/r.height)-2,5,5).data);
                }''',[x,y])
            protected=ink_sample(sx,sy)
            free=ink_sample(sx,sy+60)
            erase_between(sx,sy-14,sy+76)
            assert ink_sample(sx,sy)==protected and ink_sample(sx,sy+60)!=free
            host.wait_for_function("id=>JSON.parse(mb311RoomBoard.read()).pages[0].some(o=>o.type==='eraser'&&o.keepInkIds?.includes(id))",arg=oid,timeout=12000)
            print('PASS protected selection, undo, delete, and eraser across both locked and editable writing',flush=True)
            object_click()
            menu.get_by_text('Закріпити',exact=True).click(timeout=4000)
            host.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0][0].groupLocked===true")
            object_click('left')
            assert menu.get_by_text('Відкріпити',exact=True).is_visible()
            menu.get_by_text('Розблокувати для учнів',exact=True).click(timeout=4000)
            host.wait_for_function("id=>mbRoomObjectAccess.state(id)===false",arg=oid,timeout=9000)
            student.wait_for_function("id=>!mb314RoomLocks.has(id)",arg=oid,timeout=8000)
            assert host.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0][0].groupLocked")
            student.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0][0].groupLocked===true",timeout=8000)
            assert ink_sample(sx,sy)==protected
            object_click()
            menu.get_by_text('Відкріпити',exact=True).click(timeout=4000)
            assert not host.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0][0].groupLocked")
            # Open the menu in the same event turn as pointerup, before history assigns IDs.
            host.evaluate('''() => {
              mb19.selectTool('pen');
              window.addEventListener('pointerup',e=>{
                mb19.selectTool('select');
                document.querySelector('#c').dispatchEvent(new MouseEvent('contextmenu',{
                  bubbles:true,cancelable:true,button:2,clientX:e.clientX-20,clientY:e.clientY
                }));
              },{once:true});
            }''')
            r=host.locator('#c').bounding_box()
            x,y=r['x']+r['width']*.37,r['y']+r['height']*.25
            host.mouse.move(x,y)
            host.mouse.down()
            host.mouse.move(x+60,y,steps=5)
            host.mouse.up()
            menu.get_by_text('Заблокувати для учнів',exact=True).click(timeout=4500)
            fresh=host.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0].at(-1)._id")
            student.wait_for_function("id=>mb314RoomLocks.has(id)",arg=fresh,timeout=10000)
            assert fresh!=oid and checked_call(action='board-read',**auth)['locks']==[fresh]
            host.mouse.click(x+30,y,button='right')
            menu.get_by_text('Розблокувати для учнів',exact=True).click(timeout=4500)
            student.wait_for_function("!mb314RoomLocks.size",timeout=8000)
            student.wait_for_function("id=>JSON.parse(mb311RoomBoard.read()).pages[0].some(o=>o._id===id)",arg=fresh,timeout=8000)
            student.evaluate("mb19.selectTool('select')")
            student.mouse.click(*stroke_center(student),button='right')
            student_menu.get_by_text('Видалити',exact=True).wait_for(timeout=4000)
            assert 'для учнів' not in student_menu.inner_text()
            student.keyboard.press('Escape')
            count=host.evaluate(items)
            print('PASS first context menu and lock for new ink before history flush',flush=True)
            # Add the first stroke to the freshly selected one, without making a group.
            host.keyboard.down('Control')
            object_click('left')
            host.keyboard.up('Control')
            trigger=host.locator('#mb692-object-actions')
            trigger.click(timeout=4000)
            pair=[oid,fresh]
            def expect_locks(ids):
                student.wait_for_function("ids=>mb314RoomLocks.size===ids.length&&ids.every(id=>mb314RoomLocks.has(id))",arg=ids,timeout=10000)
                assert set(checked_call(action='board-read',**auth)['locks'])==set(ids)
            def pair_items():
                return host.evaluate("ids=>JSON.parse(mb311RoomBoard.read()).pages[0].filter(o=>ids.includes(o._id))",pair)
            menu.get_by_text('Заблокувати для учнів (2)',exact=True).click(timeout=4500)
            expect_locks(pair)
            assert len(pair_items())==2 and all('boardGroup' not in o and not o.get('groupLocked') for o in pair_items())
            state=checked_call(action='board-read',**student_auth)
            for target in pair:
                changed=json.loads(state['raw'])
                changed['pages'][0]=[o for o in changed['pages'][0] if o['_id']!=target]
                denied=exchange(dict(action='board-write',base=state['revision'],raw=json.dumps(changed),**student_auth))
                assert denied['status']==423 and denied['body']['error']=='Locked object'
            object_click()
            menu.get_by_text('Розблокувати для учнів (2)',exact=True).click(timeout=4500)
            expect_locks([])
            print('PASS Ctrl selection protected by one command, either deletion denied, no extra locks',flush=True)
            # Make the Worker reject only the second write, as on a revision conflict.
            def stale_second(route):
                data=route.request.post_data_json
                if data and data.get('action')=='lock-set' and data.get('id')==fresh:
                    return route.fallback(post_data=json.dumps(dict(data,base=-1)))
                return route.fallback()
            host.route(ORIGIN+'/api/rooms',stale_second)
            try:
                error=host.evaluate("""async ids=>{
                  try{await mbRoomObjectAccess.set(ids,true)}catch(e){return e.message}
                }""",pair)
                assert error and 'Сервер підтвердив 1 із 2 змін' in error,error
            finally:
                host.unroute(ORIGIN+'/api/rooms',stale_second)
            expect_locks([oid])
            object_click()
            assert menu.get_by_text('Розблокувати для учнів (1)',exact=True).is_visible()
            menu.get_by_text('Заблокувати для учнів (1)',exact=True).click(timeout=4500)
            expect_locks(pair)
            object_click()
            menu.get_by_text('Об’єднати в групу',exact=True).click(timeout=4500)
            assert pair_items()[0]['boardGroup']==pair_items()[1]['boardGroup']
            object_click()
            menu.get_by_text('Закріпити',exact=True).click(timeout=4500)
            assert all(o.get('groupLocked') for o in pair_items())
            host.keyboard.press('Escape')
            object_click('left')
            menu.get_by_text('Розблокувати для учнів (2)',exact=True).click(timeout=4500)
            expect_locks([])
            assert all(o.get('groupLocked') for o in pair_items())
            object_click()
            menu.get_by_text('Відкріпити',exact=True).click(timeout=4500)
            assert all(not o.get('groupLocked') for o in pair_items())
            # A touch rectangle around one member selects the whole group. Tap immediately.
            host.keyboard.press('Escape')
            touch=host_ctx.new_cdp_session(host)
            try:
                for step in range(7):
                    touch.send('Input.dispatchTouchEvent',dict(type='touchMove' if step else 'touchStart',
                               touchPoints=[dict(x=x-18+16*step,y=y-18+6*step)]))
                touch.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
                trigger.tap(timeout=4000)
                menu.get_by_text('Заблокувати для учнів (2)',exact=True).tap(timeout=4500)
            finally:
                touch.detach()
            expect_locks(pair)
            # The same layers list is reachable from the owner roster. It must respect roles.
            def open_layers_in_room(tab):
                entry=tab.locator('#v921-layer-top')
                if not entry.is_visible() and tab.locator('#mb996-more').is_visible():
                    tab.locator('#mb996-more').click(timeout=5000)
                entry.click(timeout=5000)
            open_layers_in_room(student)
            pupil_layers=student.locator('#mb142-lab')
            assert not pupil_layers.locator('option[value=room]').count()
            protected_rows=pupil_layers.locator('.mb142-row').filter(has_text='Заблоковано вчителем')
            assert protected_rows.count()==2
            assert protected_rows.locator('button:enabled, input:enabled').count()==0
            pupil_layers.locator('[data-a=close]').click()
            host.locator('#mb669-menu .mb670-service').click()
            roster.locator('[data-protected-layers]').click(timeout=5000)
            layers=host.locator('#mb142-lab')
            locked_rows=layers.locator('.mb142-protected')
            assert locked_rows.count()==2 and layers.locator('[data-a=filter]').input_value()=='room'
            assert not roster.count()
            locked_rows.first.locator('button').first.click()
            host.locator('#mb142-highlight').wait_for(timeout=3500)
            open_layers_in_room(host)
            layers.locator('[data-a=filter]').select_option('room')
            locked_rows.first.locator('button').last.click()
            expect_locks([oid])
            open_layers_in_room(host)
            layers.locator('[data-a=filter]').select_option('room')
            assert locked_rows.count()==1
            locked_rows.first.locator('button').last.click()
            expect_locks([])
            host.keyboard.press('Escape')
            print('PASS owner layers shortcut, locate and unlock individually, no pupil controls on locked objects',flush=True)
            assert host.evaluate(items)==count
            print('PASS partial conflict, mixed selection retry, touch rectangle, grouped objects and independent pin',flush=True)
            host.locator('#mb669-menu .mb670-service').click()
            member.locator('[data-grant=viewer]').click(timeout=6000)
            feedback('Редагування завершено')
            roster.locator('[data-close]').click()
            print('PASS direct pin/unpin, independent classroom locks, editor changes and deletion denied, teacher unlock',flush=True)
            host.locator('#mb-livekit-open').click(timeout=6000)
            dock=host.locator('#mb-livekit-panel')
            people=dock.locator('[data-board-row]')
            host.wait_for_function("document.querySelectorAll('#mb-livekit-panel [data-board-row]').length===2",timeout=6500)
            assert not dock.locator('[data-join]').is_visible()
            toggle_request()
            # This fixture has no WS server. Emulate only the policy invalidation.
            host.evaluate("fixtureSocket.onmessage({data:JSON.stringify({type:'policy'})})")
            dock.locator('[data-board-row][data-requested]').wait_for(timeout=7000)
            assert 'Сокіл' in people.first.inner_text()
            people.first.locator('[data-board-write=editor]').click(timeout=5000)
            feedback('Тепер ви можете писати')
            assert not checked_call(action='board-read',room=rid,token=second['token'])['canEdit']
            student.evaluate("mb19.selectTool('pen')")
            student_stroke(80)
            host.wait_for_function(items+'>'+str(count),timeout=12000)
            people.filter(has_text='Сокіл').locator('[data-board-write=viewer]').click(timeout=6500)
            feedback('Редагування завершено')
            assert not checked_call(action='status',**auth)['meetingActive']
            host.locator('#mb669-menu .mb670-service').click()
            member.wait_for(timeout=6500)
            assert dock.locator('[data-collapse]').get_attribute('aria-expanded')=='false'
            assert dock.bounding_box()['x']+dock.bounding_box()['width']<=roster.bounding_box()['x']
            dock.locator('[data-collapse]').click()
            assert not roster.count() and dock.locator('[data-collapse]').get_attribute('aria-expanded')=='true'
            print('PASS left dock and actual Worker: selected pupil edits while second viewer remains read-only, no call required',flush=True)
            host_ctx.close()
            pupil_ctx.close()
            api.stdin.close()
            print('PASS actual Worker: automatic viewing, alias, request, teacher notice, student stroke synchronized during demo and permission revoked',flush=True)
        browser.close()
finally:
    server.shutdown()
