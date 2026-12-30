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
    vendor=Path(__file__).resolve().parents[1]/'public/vendor/lesson-files-v1'
    if not all((vendor/name).exists() for name in ['legacy.js','office.js','sheet.js','tiff.js','djvu_rs.js','djvu_rs_bg.wasm','psd.js']):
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
            command=menu.locator('[data-file-row=open] button:visible').first
            # One row opens everything: a file here and, once connected, Google Drive beside it.
            assert menu.locator('[data-file-row=open]').count()==1
            for previous in ['Додати фото','Відкрити урок','Відкрити PDF','Зробити фото']:
                assert not menu.get_by_text(previous,exact=True).count()
            with p.expect_file_chooser(timeout=5000) as chooser:
                command.click(timeout=4000)
            picker=chooser.value
            accepted=picker.element.get_attribute('accept').split(',')
            assert picker.is_multiple() and 'image/*' in accepted
            for ext in ['json','pdf','docx','pptx','xlsx','odt','odp','ods','txt','md','csv','tsv','html','htm','png','jpg','jpeg','gif','webp','heic','avif','rtf','epub','tex','doc','dot','ppt','pps','xls','xlsb','tiff','tif','djvu','fb2','zip','mp4','mp3','psd','ggb','ipynb','cbz','numbers']:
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
        p.locator('#mb-action-dialog').get_by_role('button',name='Замінити дошку').click()
        p.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().length===0",timeout=5000)
        assert pages()==before
        assert not errors,errors
        print('PASS lesson picker',width,'DOCX, RTF, both JSON types, photos, undo, mixed-file rejection',flush=True)
        # Synthetic geometry handout, two slides and a two-sheet workbook,
        # saved as Office 97-2003 by LibreOffice. No macros or external links.
        fixture=Path(__file__).with_name('fixtures')/'lesson-office.zip'
        with zipfile.ZipFile(fixture) as z:
            for ext,sample,count in [('doc','Трикутник і площа',1),('ppt','Прямокутник ABCD',2),('xls','Висота',2)]:
                previous=pages()
                pick().set_files(file('Задачі.'+ext,z.read('math.'+ext)))
                dialog=p.locator('#mb54-import')
                dialog.locator('[data-commit]:enabled').wait_for(timeout=15000)
                dialog.locator('[data-commit]').click()
                dialog.wait_for(state='detached',timeout=8000)
                new=pages()
                assert new[:len(previous)]==previous
                added=new[len(previous):]
                assert len(added)==count,(ext,len(added))
                assert sample in json.dumps(added,ensure_ascii=False),ext
                if ext in ('doc','ppt'):assert any(o['type']=='img' for page in added for o in page)
        previous=pages()
        archive={'Фото.jpg':jpeg,'Задача.txt':b'Geometry','other.bin':b'x','nested.zip':b'zip'}
        archive.update({'Тема '+str(i)+'/Вправа.txt':b'Text' for i in range(10)})
        pick().set_files(file('урок.zip',package(archive)))
        view=p.locator('#mb54-view')
        view.locator('[data-entry]').first.wait_for(timeout=5000)
        assert view.locator('[data-entry]').count()==12
        assert view.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        search=view.locator('[data-search]')
        search.fill('тЕма 7')
        assert view.locator('[data-entry]:visible').count()==1
        assert 'Тема 7/' in view.locator('[data-entry]:visible').first.inner_text()
        search.fill('ФОТО')
        view.get_by_text('Фото.jpg',exact=True).click()
        p.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages.flat().length===n+1",arg=sum(map(len,previous)),timeout=6000)
        previous=pages()
        pick().set_files(file('broken.doc',b'not an Office file'))
        p.wait_for_function("()=>{const el=document.querySelector('#mb54-import [data-status]');return el&&el.textContent&&!el.textContent.includes('Читання документа')}",timeout=6500)
        assert p.locator('#mb54-import [data-commit]').is_disabled()
        p.locator('#mb54-import [data-close]').click()
        assert pages()==previous
        # Build an uncompressed grayscale TIFF with one 16 x 8 strip.
        import struct
        entries=[(256,16),(257,8),(258,8),(259,1),(262,1),(273,8+2+9*12+4),(277,1),(278,8),(279,128)]
        tiff=struct.pack('<2sHIH',b'II',42,8,len(entries))+b''.join(struct.pack('<HHII',tag,4,1,value) for tag,value in entries)+b'\0'*4+bytes(range(128))
        pick().set_files(file('зошит.TIF',tiff))
        preview=p.locator('#mb54-pdf')
        preview.locator('[data-commit]:enabled').wait_for(timeout=6000)
        assert 'TIFF' in preview.locator('h2').inner_text()
        preview.locator('[data-commit]').click()
        preview.wait_for(state='detached',timeout=6000)
        assert pages()[:-1]==previous and any(o['type']=='img' for o in pages()[-1])
        assert not errors,errors
        print('PASS extra formats',width,'DOC, PPT, XLS, ZIP choice, broken file, TIFF',flush=True)
        # Some mobile providers omit the suffix and report application/octet-stream.
        from browser_pdf import sample_pdf
        pick().set_files(file('Підручник',sample_pdf(2)))
        preview.locator('[data-commit]:enabled').wait_for(timeout=8000)
        assert 'PDF' in preview.locator('h2').inner_text()
        with p.expect_file_chooser(timeout=6000) as chooser:
            preview.locator('[data-pick]').click()
        assert chooser.value.is_multiple() and '.docx' in chooser.value.element.get_attribute('accept')
        chooser.value.set_files(file('Завдання',docx))
        dialog.locator('[data-commit]:enabled').wait_for(timeout=6000)
        assert 'Прямокутний трикутник' in dialog.locator('[data-body]').first.input_value()
        assert dialog.locator('[data-file]').is_hidden()
        assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        dialog.locator('[data-close]').click()
        previous=pages()
        pick().set_files(file('Фото без розширення',jpeg))
        p.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages.flat().length===n+1",arg=sum(map(len,previous)),timeout=6000)
        assert pages()[-1][-1]['type']=='img'
        formula=b'<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mfrac><msup><mi>x</mi><mn>2</mn></msup><msqrt><mn>3</mn></msqrt></mfrac><annotation>ignore me</annotation></semantics></math>'
        pick().set_files(file('Вираз.mathml',formula))
        dialog.locator('[data-commit]:enabled').wait_for(timeout=6500)
        assert 'x^(2)' in dialog.inner_text()
        dialog.locator('[data-commit]').click()
        dialog.wait_for(state='detached',timeout=6000)
        expr=next(obj['tree'][0] for obj in pages()[-1] if obj['type']=='formula')
        assert expr['t']=='f' and expr['s'][0][0]['t']=='pw' and expr['s'][1][0]['t']=='r'
        # Sample Jupyter cell and a Windows-1251 text handout use text only.
        notebook=json.dumps({'cells':[{'source':['print(123)'],'outputs':[{'text':'ignore me'}]}]}).encode()
        for name,body,expected in [('Дані.ipynb',notebook,'print(123)'),('Урок.txt','Площа круга'.encode('cp1251'),'Площа круга')]:
            pick().set_files(file(name,body))
            dialog.locator('[data-commit]:enabled').wait_for(timeout=6000)
            out=dialog.locator('[data-body]').first.input_value()
            assert expected in out and 'ignore me' not in out
            dialog.locator('[data-close]').click()
        print('PASS',width,'extensionless PDF, DOCX and JPEG, switch file, editable MathML, Jupyter and Ukrainian text',flush=True)
        assert not errors,errors
        # A blank DjVu page with an uncompressed UTF-8 text layer, no external assets.
        def chunk(tag,payload):
            return tag+len(payload).to_bytes(4,'big')+payload+b'\0'*(len(payload)%2)
        info=struct.pack('>HH',500,360)+bytes([24,0,100,0,22,1])
        text='Задача 302'.encode()
        book=b'AT&T'+chunk(b'FORM',b'DJVU'+chunk(b'INFO',info)+chunk(b'TXTa',len(text).to_bytes(3,'big')+text))
        previous=pages()
        pick().set_files(file('Збірник.djvu',book))
        preview.locator('[data-commit]:enabled').wait_for(timeout=8000)
        assert 'DjVu' in preview.locator('h2').inner_text()
        preview.locator('[data-text]').check()
        preview.locator('[data-commit]').click()
        preview.locator('[data-result]:enabled').wait_for(timeout=6000)
        assert 'Задача 302' in preview.locator('[data-result]').input_value()
        preview.locator('[data-close]').click()
        assert previous==pages()
        # Uncompressed 4 x 3 RGB Photoshop composite with no layers.
        psd=struct.pack('>4sH6xHIIHH',b'8BPS',1,3,3,4,8,3)+bytes(14)+bytes([130])*12+bytes([90])*12+bytes([240])*12
        pick().set_files(file('Схема.psd',psd))
        p.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages.flat().length===n+1",arg=sum(map(len,previous)),timeout=8000)
        assert pages()[-1][-1]['type']=='img'
        previous=pages()
        # Silent PCM audio and a one-second 64 x 48 blue VP8 test clip.
        sound=struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',8036,b'WAVE',b'fmt ',16,1,1,8000,8000,1,8,b'data',8000)+bytes([128])*8000
        pick().set_files(file('Аудіо.wav',sound,'audio/wav'))
        view.locator('audio').wait_for(timeout=5000)
        p.wait_for_function("document.querySelector('#mb54-view audio')?.readyState>=1",timeout=6500)
        assert view.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        view.locator('[data-close]').click()
        assert pages()==previous
        pick().set_files(file('Урок.webm',fixture.with_name('lesson-frame.webm').read_bytes(),'video/webm'))
        view.locator('video').wait_for(timeout=5000)
        view.locator('video').evaluate('v=>{v.muted=true;return v.play()}')
        view.locator('[data-commit]:enabled').wait_for(timeout=6500)
        assert view.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        view.locator('[data-commit]').click()
        p.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages.flat().length===n+1",arg=sum(map(len,previous)),timeout=6500)
        assert pages()[-1][-1]['type']=='img' and 'blob:' not in p.evaluate('mb311RoomBoard.read()')
        assert not errors,errors
        print('PASS',width,'DjVu text, PSD image, local audio playback and adding a single video frame',flush=True)
        ctx.close()
