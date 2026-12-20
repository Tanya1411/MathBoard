"""Exercise the unified lesson picker with local synthetic files."""
from pathlib import Path
import base64
import io
import json
import zipfile


def package(parts):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
        for path,content in parts.items():
            z.writestr(path,content)
    return buf.getvalue()


def check_lesson_files(browser,base):
    if not (Path(__file__).resolve().parents[1]/'public/vendor/lesson-files-v1/office.js').exists():
        import subprocess
        subprocess.run(['sh','scripts/build-pdf.sh'],cwd=Path(__file__).resolve().parents[1],check=True)
    for width,height in [(1366,900),(390,844)]:
        ctx=browser.new_context(viewport=dict(width=width,height=height),has_touch=width<500,service_workers='block')
        ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        p=ctx.new_page()
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(base+'/board.html',wait_until='domcontentloaded')
        p.wait_for_function("window.mb54Import && window.mb311RoomBoard && document.querySelector('#mb18-board-btn')")
        if width<500:p.wait_for_function("document.body.classList.contains('mb1708-mobile')")
        def pick():
            p.locator('#mb18-board-btn').click(timeout=6000)
            menu=p.locator('#mb18-board-pop')
            command=menu.get_by_text('Відкрити',exact=True)
            assert command.count()==1
            assert menu.locator('button').evaluate_all("bs=>bs.filter(b=>b.textContent.trim().startsWith('Відкрити')).length")==1
            for previous in ['Додати фото','Відкрити урок','Відкрити PDF','Зробити фото']:
                assert not menu.get_by_text(previous,exact=True).count()
            with p.expect_file_chooser(timeout=5000) as chooser:
                command.click(timeout=4000)
            picker=chooser.value
            accepted=picker.element.get_attribute('accept').split(',')
            assert picker.is_multiple() and 'image/*' in accepted
            for ext in ['json','pdf','docx','pptx','xlsx','odt','odp','ods','txt','md','csv','tsv','html','htm','png','jpg','jpeg','gif','webp','heic','avif','rtf','epub','tex']:
                assert '.'+ext in accepted,ext
            return picker
        def file(name,data,mime='application/octet-stream'):
            return dict(name=name,buffer=data,mimeType=mime)
        def pages():
            return p.evaluate('JSON.parse(mb311RoomBoard.read()).pages')
        before=pages()
        raw=p.evaluate('mb311RoomBoard.read()')
        jpeg=base64.b64decode(p.evaluate("""()=>{
          const c=document.createElement('canvas');c.width=640;c.height=480;
          const g=c.getContext('2d');g.fillStyle='#247ab3';g.fillRect(0,0,640,480);
          return c.toDataURL('image/jpeg').split(',')[1];
        }"""))
        photo=file('Знімок.JPG',jpeg,'image/jpeg')
        pick().set_files(photo)
        p.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().filter(o=>o.type==='img').length===1",timeout=5000)
        assert len(pages())==len(before)
        pick().set_files([photo,file('Фото',jpeg,'image/jpeg')])
        p.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().filter(o=>o.type==='img').length===3",timeout=5000)
        images=pages()[0]
        assert images[-2]['b']['x']<images[-1]['a']['x']
        p.locator('#undo').first.evaluate('b=>b.click()')
        p.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().length===1",timeout=4000)
        if width<500:
            pick().set_files(photo)
            p.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().length===2",timeout=5000)
        previous=pages()
        docx=package({'word/document.xml':'<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>Прямокутний трикутник</w:t></w:r></w:p></w:body></w:document>'})
        bundle=json.dumps(dict(format='mathboard-lesson-import-v1',sections=[dict(title='Урок',body='Координати')])).encode()
        rtf=br'{\rtf1\ansi\deff0 {\fonttbl {\f0 Arial;}}\f0\fs24 Geometry lesson 135\par}'
        for item,expected in [(file('Матеріал.JSON',bundle),'Координати'),(file('Notes.rtf',rtf),'Geometry lesson 135'),(file('Вправи.DOCX',docx),'Прямокутний трикутник')]:
            pick().set_files(item)
            dialog=p.locator('#mb54-import')
            dialog.locator('[data-body]').first.wait_for(timeout=6000)
            assert expected in dialog.locator('[data-body]').first.input_value()
            if not item['name'].endswith('DOCX'):
                dialog.locator('[data-close]').click()
                assert previous==pages()
            else:
                dialog.locator('[data-commit]').click()
                dialog.wait_for(state='detached',timeout=6000)
                assert pages()[:-1]==previous
                assert any(expected in obj.get('text','') for obj in pages()[-1])
        pick().set_files([photo,file('Notes.rtf',rtf)])
        p.locator('#mb-action-dialog').wait_for(timeout=5000)
        p.keyboard.press('Escape')
        p.locator('#mb-action-dialog').wait_for(state='hidden',timeout=5000)
        assert len(pages())==len(previous)+1
        pick().set_files(file('Моя дошка.json',raw.encode(),'application/json'))
        p.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().length===0",timeout=5000)
        assert pages()==before
        assert not errors,errors
        print('PASS lesson picker',width,'DOCX, RTF, both JSON types, photos, undo, mixed-file rejection',flush=True)
        ctx.close()
