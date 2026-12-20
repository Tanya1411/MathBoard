"""PDF menu, local PDF.js worker and real board import using synthetic documents."""
from pathlib import Path
import base64
import subprocess


def sample_pdf(count,scan=None):
    # Valid vector/text document with distinct page labels and a visible coloured area.
    children=' '.join(f'{4+i*2} 0 R' for i in range(count))
    objects=['<< /Type /Catalog /Pages 2 0 R >>',
             f'<< /Type /Pages /Count {count} /Kids [{children}] >>',
             '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    for i in range(count):
        if i==0 and scan:
            stream='q 480 0 0 240 0 0 cm /Image1 Do Q\n'
            objects.extend([f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 240] /Resources << /XObject << /Image1 {4+count*2} 0 R >> >> /Contents 5 0 R >>',
                            f'<< /Length {len(stream)} >>\nstream\n{stream}endstream'])
            continue
        stream=f'0 0 1 rg 15 10 110 60 re f BT /F1 22 Tf 12 120 Td (Example {i+1}) Tj ET\n'
        objects.extend(['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 220] /Resources << /Font << /F1 3 0 R >> >> /Contents '+str(5+i*2)+' 0 R >>',
                        f'<< /Length {len(stream)} >>\nstream\n{stream}endstream'])
    if scan:
        objects.append(f'<< /Type /XObject /Subtype /Image /Width 1440 /Height 720 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {len(scan)} >>\nstream\n'.encode()+scan+b'\nendstream')
    data=b'%PDF-1.4\n'
    offsets=[]
    for i,body in enumerate(objects,1):
        offsets.append(len(data))
        data+=f'{i} 0 obj\n'.encode()+(body if isinstance(body,bytes) else body.encode())+b'\nendobj\n'
    end=len(data)
    data+=f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode()
    for pos in offsets:
        data+=f'{pos:010d} 00000 n \n'.encode()
    return data+f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{end}\n%%EOF\n'.encode()


def check_pdf(browser,base):
    root=Path(__file__).resolve().parents[1]
    if not all((root/'public/vendor'/name).exists() for name in ('pdfjs-4.10.38/pdf.worker.js','ocr-6.0.0/core.js')):
        subprocess.run(['sh','scripts/build-pdf.sh'],cwd=root,check=True)
    for width,height,action in [(1366,900,'Відкрити урок'),(390,844,'Відкрити PDF')]:
        ctx=browser.new_context(viewport=dict(width=width,height=height),service_workers='block',has_touch=width<500)
        page=ctx.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        requests=[]
        def local_only(route):
            url=route.request.url
            requests.append(url)
            if url.startswith(base+'/'):return route.continue_()
            return route.abort()
        ctx.route('**/*',local_only)
        page.goto(base+'/board.html',wait_until='domcontentloaded')
        page.wait_for_function("window.mb54Import && window.mb311RoomBoard && document.querySelector('#mb18-board-btn')")
        if width<500:page.wait_for_function("document.body.classList.contains('mb1708-mobile')")
        old=page.evaluate('JSON.parse(mb311RoomBoard.read()).pages')
        def choose(name,content):
            page.locator('#mb18-board-btn').click(timeout=5500)
            command=page.locator('#mb18-board-pop').get_by_text(action,exact=True)
            with page.expect_file_chooser(timeout=5000) as picked:
                command.click(timeout=4500)
            accept=picked.value.element.get_attribute('accept')
            assert '.pdf' in accept and ('урок' not in action or '.json' in accept),accept
            picked.value.set_files(dict(name=name,mimeType='application/pdf',buffer=content))
        dialog=page.locator('#mb54-pdf')
        choose('Вправи.PDF',sample_pdf(155 if width<500 else 3))
        try:
            dialog.locator('[data-commit]:enabled').wait_for(timeout=12000)
        except Exception:
            print('PDF failed',width,errors,dialog.locator('[data-status]').all_text_contents(),[u for u in requests if 'pdf' in u.lower()],flush=True)
            raise
        assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().left>=0 && d.getBoundingClientRect().right<=innerWidth+1')
        assert dialog.locator('canvas').evaluate("c=>c.getContext('2d').getImageData(c.width/3,c.height*.85,1,1).data[0]<50")
        assert any(u.startswith(base+'/vendor/pdfjs-') and u.endswith('/pdf.worker.js') for u in requests),requests[-6:]
        assert not any('cdn.jsdelivr.net/npm/pdfjs' in u for u in requests)
        if width<500:
            assert dialog.locator('[data-pages]').input_value()=='1'
            dialog.locator('[data-pages]').fill('152')
            dialog.locator('[data-text]').check()
        else:
            dialog.locator('[data-pages]').fill('4')
            assert dialog.locator('[data-commit]').is_disabled()
            dialog.locator('[data-next]').click()
            dialog.locator('[data-next]:enabled').wait_for()
            dialog.locator('[data-here]').click()
            assert dialog.locator('[data-pages]').input_value()=='2'
            dialog.locator('[data-pages]').fill('2–3, 2')
        dialog.locator('[data-commit]').click()
        if width<500:
            dialog.locator('[data-review]').wait_for(timeout=7000)
            assert 'Example 152' in dialog.locator('[data-result]').input_value()
            assert not any('ocr-' in u for u in requests)
            dialog.locator('[data-commit]').click()
        try:dialog.wait_for(state='detached',timeout=11000)
        except Exception:
            print('PDF commit failed',errors,dialog.locator('[data-status]').all_text_contents(),flush=True)
            raise
        result=page.evaluate('JSON.parse(mb311RoomBoard.read())')
        pages=result['pages']
        assert pages[:len(old)]==old and result['pi']==len(old)
        if width<500:
            assert len(pages)==len(old)+1 and any('Example 152' in o.get('text','') for o in pages[-1])
        else:
            assert len(pages)==len(old)+2 and all(any(o['type']=='img' for o in p) for p in pages[-2:])
            choose('broken.pdf',b'not a PDF')
            page.wait_for_function("document.querySelector('#mb54-pdf [data-status]')?.textContent.includes('пошкоджений')",timeout=6000)
            assert dialog.locator('[data-commit]').is_disabled()
            dialog.locator('[data-close]').click()
            assert page.evaluate('JSON.parse(mb311RoomBoard.read()).pages')==pages
            page.evaluate("""bytes=>{
              const dt=new DataTransfer();
              dt.items.add(new File([new Uint8Array(bytes)],'dropped.pdf',{type:'application/pdf'}));
              document.querySelector('#c').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
            }""",list(sample_pdf(1)))
            dialog.locator('[data-commit]:enabled').wait_for(timeout=8000)
            dialog.locator('[data-close]').click()
            assert page.evaluate('JSON.parse(mb311RoomBoard.read()).pages')==pages
        # First page is just a JPEG. Third page has an embedded text layer.
        scan=base64.b64decode(page.evaluate("""()=>{
          const c=document.createElement('canvas');c.width=1440;c.height=720;
          const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,1440,720);
          g.fillStyle='black';g.font='64px "DejaVu Sans", sans-serif';
          g.fillText('Математика для учнів',100,155);
          g.fillText('Знайдіть площу квадрата',100,280);
          g.fillText('Geometry lesson 12345',100,405);
          return c.toDataURL('image/jpeg',0.96).split(',')[1];
        }"""))
        choose('Скан.pdf',sample_pdf(3,scan))
        dialog.locator('[data-pages]:enabled').fill('1, 3')
        dialog.locator('[data-text]').check()
        if width>500:
            dialog.locator('[data-commit]').click()
            dialog.locator('[data-stop]').click()
            page.wait_for_function("document.querySelector('#mb54-pdf [data-status]').textContent.includes('Зупинено')",timeout=6000)
            assert page.evaluate('JSON.parse(mb311RoomBoard.read()).pages')==pages
        dialog.locator('[data-commit]').click()
        try:
            dialog.locator('[data-result]:enabled').wait_for(timeout=45000)
        except Exception:
            print('OCR failed',errors,dialog.locator('[data-status]').all_text_contents(),requests[-7:],flush=True)
            raise
        result=dialog.locator('[data-result]')
        text=result.input_value()
        assert 'Математика' in text and '12345' in text and 'Geometry' in text,text
        assert all(any(u==base+'/vendor/ocr-6.0.0/'+f for u in requests) for f in ['core.js','ukr.traineddata','eng.traineddata'])
        assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        result.fill('Знайдіть площу квадрата зі стороною 7 см.')
        dialog.locator('[data-keep]').check()
        dialog.locator('[data-next]').click()
        dialog.locator('[data-result]:enabled').wait_for()
        assert 'Example 3' in result.input_value()
        assert not dialog.locator('[data-keep]').is_checked()
        dialog.locator('[data-prev]').click()
        dialog.locator('[data-result]:enabled').wait_for()
        assert '7 см' in result.input_value()
        assert dialog.locator('[data-keep]').is_checked()
        dialog.locator('[data-commit]').click()
        dialog.wait_for(state='detached',timeout=9000)
        after=page.evaluate('JSON.parse(mb311RoomBoard.read()).pages')
        assert after[:-2]==pages and any(o['type']=='img' for o in after[-2])
        assert any('7 см' in o.get('text','') for o in after[-2])
        assert any('Example 3' in o.get('text','') for o in after[-1])
        print('PASS OCR',width,'Ukrainian/English scan, mixed selections, corrections and original',flush=True)
        assert not errors,errors
        print('PASS PDF',width,action,'self-hosted worker, preview and selected pages, original work preserved',flush=True)
        ctx.close()
