"""Test the LiveKit panel without real video, accounts, or network requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1] / 'public'
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={'width': 1366, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/*', lambda route: route.abort())
    page.set_content('<main><button id="mb-livekit-open">Відеозв’язок</button><canvas id="board" width="600" height="500"></canvas></main>')
    # Load the real packaged SDK without connecting or requesting permissions.
    page.add_script_tag(path=str(ROOT / 'vendor' / 'livekit-client.umd.js'))
    assert page.evaluate("typeof LivekitClient.Room === 'function' && !!LivekitClient.RoomEvent")
    page.evaluate("""() => {
      const state=window.fixture={configured:true,active:false,allowed:false,owner:true,members:[{id:'fixture-member',label:'Учасник 1',allowed:false}],generation:''};
      window.calls=[];window.mediaChanges=[];window.disconnects=0;
      window.mbRoomVideo={available:()=>true,async request(action,d){
        calls.push(action);
        if(action==='video-start')Object.assign(state,{active:true,allowed:true,generation:'fixture-video'});
        if(action==='video-admit')state.members[0].allowed=d.allowed;
        if(action==='video-stop')Object.assign(state,{active:false,allowed:false,generation:''});
        if(action==='video-token')return {url:'wss://fixture.livekit.cloud',token:'fixture-token',generation:state.generation};
        return structuredClone(state);
      }};
      window.mbDialogs={confirm:async()=>true};
      const E=Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','ParticipantConnected','ParticipantDisconnected','LocalTrackPublished','LocalTrackUnpublished','Disconnected'].map(x=>[x,x]));
      window.LivekitClient={RoomEvent:E,Room:class {
        constructor(){this.events={};this.state='disconnected';this.remoteParticipants=new Map();this.localParticipant={identity:'local',isCameraEnabled:false,isMicrophoneEnabled:false,setCameraEnabled:async enabled=>{this.localParticipant.isCameraEnabled=enabled;mediaChanges.push(['camera',enabled])},setMicrophoneEnabled:async enabled=>{this.localParticipant.isMicrophoneEnabled=enabled;mediaChanges.push(['mic',enabled])}}}
        on(e,f){this.events[e]=f;return this}
        async connect(url,token){if(token!=='fixture-token')throw Error('unexpected token');this.state='connected'}
        async disconnect(){disconnects++;this.state='disconnected';this.events.Disconnected?.()}
        async startAudio(){}
      }};
    }""")
    page.add_script_tag(path=str(ROOT / 'livekit-video.js'))
    page.evaluate('window.mbLivekitPanel.open()')
    panel = page.locator('#mb-livekit-panel')
    expect(panel).to_be_visible()
    expect(panel.locator('[data-start]')).to_be_visible()
    expect(panel.locator('[data-join]')).to_be_hidden()
    panel.locator('[data-start]').click()
    expect(panel.locator('[data-join]')).to_be_visible()
    panel.locator('[data-admissions] summary').click()
    panel.locator('[data-members] button').click()
    expect(panel.locator('[data-members] button')).to_have_text('Відкликати')
    panel.locator('[data-join]').click()
    expect(panel.locator('[data-mic]')).to_be_visible()
    assert page.evaluate('mediaChanges.length') == 0, 'join must not turn on camera/mic'
    expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed', 'false')
    panel.locator('[data-camera]').click()
    expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed', 'true')
    panel.locator('[data-mic]').click()
    expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed', 'true')
    panel.locator('[data-collapse]').click()
    expect(panel.locator('.mb-lk-body')).to_be_hidden()
    assert page.evaluate('disconnects') == 0
    page.evaluate('window.mbLivekitPanel.open()')
    expect(panel.locator('.mb-lk-body')).to_be_visible()
    for width,height in [(360,640),(768,1024),(1366,900)]:
        page.set_viewport_size({'width':width,'height':height})
        bounds=panel.bounding_box()
        assert bounds['x']>=0 and bounds['x']+bounds['width']<=width+1, bounds
        assert bounds['y']>=0 and bounds['y']+bounds['height']<=height+1, bounds
    panel.locator('[data-end]').click()
    expect(panel.locator('[data-start]')).to_be_visible()
    assert page.evaluate('disconnects') == 1
    page.evaluate("Object.assign(fixture,{owner:false,active:true,allowed:false,generation:'other'})")
    panel.locator('[data-refresh]').click()
    expect(panel.locator('[data-status]')).to_contain_text('дозволу')
    expect(panel.locator('[data-join]')).to_be_hidden()
    expect(panel.locator('[data-start]')).to_be_hidden()
    page.evaluate('fixture.allowed=true')
    panel.locator('[data-refresh]').click()
    expect(panel.locator('[data-join]')).to_be_visible()
    panel.locator('[data-join]').click()
    expect(panel.locator('[data-leave]')).to_be_visible()
    page.evaluate('fixture.allowed=false')
    panel.locator('[data-refresh]').click()
    expect(panel.locator('[data-leave]')).to_be_hidden()
    assert page.evaluate('disconnects') == 2
    panel.locator('[data-close]').click()
    expect(panel).to_have_count(0)
    assert not errors, errors
    browser.close()
print('PASS LiveKit floating panel: owner admission, muted join, explicit camera/mic, collapse, viewport, stop and revoked access')
