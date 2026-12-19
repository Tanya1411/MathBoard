"""Exercise private assessment controls on real board pages, with synthetic data only."""
import json

from playwright.sync_api import expect


def open_learning(page):
    page.wait_for_function("document.documentElement.dataset.mbStartup==='ready'", timeout=8000)
    if page.evaluate("document.body.classList.contains('mb1708-mobile') && !document.body.classList.contains('mb1708-open')"):
        page.locator('#mb1708-toolbar [data-menu]').click(timeout=5000)
    page.locator('#mb18-lesson-btn').click(timeout=5000)
    page.locator('#mb-individual-open').click(timeout=5000)
    frame = page.frame_locator('#mb-individual-panel iframe')
    frame.locator('#choose option').nth(23).wait_for(state='attached', timeout=8000)
    frame.locator('[data-tab="0"]').wait_for(state='visible', timeout=8000)
    assert frame.locator('body').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    return frame


def test_individual_learning(browser, base):
    ctx = browser.new_context(viewport={'width': 1366, 'height': 820}, service_workers='block')
    try:
        ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
        p = ctx.new_page()
        p.set_default_timeout(6500)
        p.goto(base+'/board.html', wait_until='domcontentloaded')
        p.wait_for_function('!!window.mb54Board?.add')
        assert not p.locator('#mb-individual-panel').count()
        initial = p.evaluate('JSON.parse(mb311RoomBoard.read()).pages.length')
        f = open_learning(p)
        assert f.locator('#choose option').count() == 24
        f.locator('#settings summary').click()
        f.locator('[data-meta=who]').fill('MB_PRIVATE_CODE')
        keys = dict(version='math8-keys-1', items=[
            dict(id=i, key='MB_HIDDEN_KEY', half='partial', hint='hint', sol='answer')
            for i in range(1, 25)])
        f.locator('#keyInput').set_input_files(dict(name='keys.json', mimeType='application/json',
                                                    buffer=json.dumps(keys).encode()))
        f.locator('#forget').wait_for(state='visible')
        f.locator('#settings summary').click()
        f.locator('#choose').select_option('8')
        f.locator('[data-k=first]').select_option('2')
        f.locator('[data-k=aid]').select_option('2')
        f.locator('[data-k=after]').select_option('1')
        f.locator('[data-k=focus]').check()
        f.locator('[data-k=note]').fill('MB_PRIVATE_NOTE')
        f.locator('[data-send=main]').click()
        p.locator('#mb-individual-resume').click()
        snap = p.evaluate('mb311RoomBoard.read()')
        assert not any(key in snap for key in ['MB_PRIVATE_CODE','MB_HIDDEN_KEY','MB_PRIVATE_NOTE'])
        assert len(json.loads(snap)['pages']) == initial+1 and 'x² − 9' in snap
        assert f.locator('[data-k=note]').input_value() == 'MB_PRIVATE_NOTE'
        f.get_by_text('Повторна задача', exact=True).click()
        f.locator('[data-send=repeat]').click()
        p.locator('#mb-individual-resume').click()
        snap = p.evaluate('mb311RoomBoard.read()')
        assert len(json.loads(snap)['pages']) == initial+2 and 't² − 16' in snap
        f.locator('[data-k=repeat]').select_option('1')
        f.locator('[data-tab="3"]').click()
        assert 'Скорочення' in f.locator('#goals').inner_text()
        f.locator('#see').click()
        assert f.locator('#report .num strong').all_text_contents() == ['1','0','1','0']
        assert 'MB_PRIVATE_NOTE' in f.locator('#report').inner_text()
        assert 'MB_HIDDEN_KEY' not in f.locator('#report').inner_text()
        with p.expect_download() as saved:
            f.locator('#save').click()
        record = saved.value.path().read_text()
        assert json.loads(record)['items'][8]['repeat'] == 1 and 'MB_HIDDEN_KEY' not in record
        p.locator('#mb-individual-panel button[aria-label="Закрити панель"]').click()
        p.set_viewport_size(dict(width=390, height=844))
        p.wait_for_function("document.body.classList.contains('mb1708-mobile')")
        f = open_learning(p)
        assert f.locator('#report').is_visible()
        f.locator('[data-tab="0"]').click()
        assert f.locator('[data-k=note]').input_value() == 'MB_PRIVATE_NOTE'
        assert p.locator('#mb-individual-panel').bounding_box()['width'] <= 390
        f.locator('#settings summary').click()
        f.locator('#reset').click()
        f.locator('#confirm [value=ok]').click()
        # The profile is already visible before the native close event runs.
        expect(f.locator('[data-meta=who]')).to_have_value('')
        expect(f.locator('#report')).to_be_empty()
        assert 'MB_PRIVATE_NOTE' not in f.locator('#report').text_content()
        f.locator('#upload').set_input_files(dict(name='record.json', mimeType='application/json',buffer=record.encode()))
        f.locator('#settings:not([open])').wait_for(state='attached')
        f.locator('#choose').select_option('8')
        assert f.locator('[data-k=note]').input_value() == 'MB_PRIVATE_NOTE'
        print('PASS individual learning: desktop, mobile, tasks, privacy, plan, report and JSON', flush=True)
    finally:
        ctx.close()


def test_shared_learning(host, student):
    expect(student.locator('#mb-individual-open')).to_have_js_property('hidden', True)
    assert not student.locator('#mb-individual-panel').count()
    f = open_learning(host)
    f.locator('[data-k=note]').fill('MB_PRIVATE_NOTE')
    f.locator('[data-send=main]').click(timeout=6000)
    host.locator('#mb-individual-resume').wait_for(state='visible', timeout=5000)
    student.wait_for_function("mb311RoomBoard.read().includes('Завдання № 1')", timeout=15000)
    assert 'MB_PRIVATE_NOTE' not in student.evaluate('mb311RoomBoard.read()')
    assert 'MB_PRIVATE_NOTE' not in host.evaluate('mb311RoomBoard.read()')
    print('PASS individual learning: only task is published to the room', flush=True)
