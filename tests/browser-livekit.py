"""Test the LiveKit panel without real video, accounts, or network requests."""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1] / 'public'
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={'width': 1366, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    # Devices are asked for before the call and let go again.
    page.add_init_script("""window.asked=[];if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async kinds=>{
      asked.push(Object.keys(kinds).join());if(window.denied)throw new DOMException('fixture','NotAllowedError');return {getTracks:()=>[{stop(){asked.push('stop')}}]}}})""")
    page.route('**/*', lambda route: route.abort())
    page.route('http://127.0.0.1:9000/**', lambda route: route.fulfill(status=200,body=''))
    page.goto('http://127.0.0.1:9000/')
    page.set_content('<main><button id="mb-livekit-open">Відеозв’язок</button><canvas id="board" width="600" height="500"></canvas></main>')
    # Trigger the real lazy loader. It must not request a token or media before joining.
    page.route('**/vendor/livekit-client.umd.js',lambda r:r.fulfill(path=str(ROOT/'vendor'/'livekit-client.umd.js'),content_type='application/javascript'))
    page.add_script_tag(path=str(ROOT / 'livekit-video.js'))
    assert page.evaluate('window.mbLivekitPanel.checkClient()')
    assert page.locator('#mb-livekit-panel').count()==0
    print('PASS readiness loaded packaged LiveKit SDK without opening a room')
    assert page.evaluate("typeof LivekitClient.Room === 'function' && !!LivekitClient.RoomEvent")
    page.evaluate("""() => {
      const state=window.fixture={configured:true,active:false,allowed:false,owner:true,members:[{id:'fixture-member',label:'Учасник 1',allowed:false}],generation:''};
      window.calls=[];window.mediaChanges=[];window.disconnects=0;window.fixtureRooms=[];
      window.mbRoomVideo={available:()=>true,async request(action,d){
        calls.push(action);
        if(action==='video-state'&&window.failRefresh)throw Object.assign(Error('Fixture network disappeared'),window.failCode?{code:window.failCode}:{});
        if(action===window.deferAction){window.deferAction=null;return new Promise(resolve=>window.resolveDeferred=resolve)}
        if(action==='video-start')Object.assign(state,{active:true,allowed:true,generation:'fixture-video'});
        if(action==='video-admit'){state.members[0].allowed=d.allowed;if(!d.allowed)Object.assign(state,{active:false,allowed:false,generation:''});}
        if(action==='video-stop')Object.assign(state,{active:false,allowed:false,generation:''});
        if(action==='video-token')return {url:'ws://127.0.0.1:7880',token:'fixture-token',generation:state.generation};
        return structuredClone(state);
      }};
      window.mbDialogs={confirm:async()=>true};
      const E=Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','ParticipantConnected','ParticipantDisconnected','LocalTrackPublished','LocalTrackUnpublished','Disconnected','Reconnecting','SignalReconnecting','Reconnected'].map(x=>[x,x]));
      const DisconnectReason=window.LivekitClient.DisconnectReason;
      window.LivekitClient={RoomEvent:E,DisconnectReason,Room:class {
        constructor(){fixtureRooms.push(this);this.events={};this.state='disconnected';this.remoteParticipants=new Map();this.localParticipant={identity:'local',isCameraEnabled:false,isMicrophoneEnabled:false,setCameraEnabled:async enabled=>{if(enabled&&window.cameraError)throw new DOMException('fixture',window.cameraError);if(enabled&&window.deferCamera){window.deferCamera=false;await new Promise(resolve=>window.resolveCamera=resolve)}this.localParticipant.isCameraEnabled=enabled;mediaChanges.push(['camera',enabled])},setMicrophoneEnabled:async enabled=>{this.localParticipant.isMicrophoneEnabled=enabled;mediaChanges.push(['mic',enabled])}}}
        on(e,f){this.events[e]=f;return this}
        async connect(url,token){if(token!=='fixture-token')throw Error('unexpected token');this.state='connected'}
        async disconnect(){disconnects++;this.state='disconnected';this.events.Disconnected?.()}
        async startAudio(){}
      }};
    }""")
    page.evaluate('window.mbLivekitPanel.open()')
    panel = page.locator('#mb-livekit-panel')
    expect(panel).to_be_visible()
    expect(panel.locator('[data-start]')).to_be_visible()
    expect(panel.locator('[data-join]')).to_be_hidden()
    panel.locator('[data-start]').click()
    for name in ['camera','mic']:
        expect(panel.locator('[data-'+name+']')).to_have_attribute('aria-pressed','true')
    assert page.evaluate('asked')==['audio,video','stop']
    assert page.evaluate("calls.filter(a=>['video-start','video-token'].includes(a))")==['video-start','video-token']
    assert panel.locator('[data-admissions]').evaluate('el=>el.open')
    panel.locator('[data-members] button').click()
    expect(panel.locator('[data-members] button')).to_have_text('Прибрати з відео')
    # A teacher whose link has dropped comes back; without devices when so chosen.
    page.evaluate("(()=>{const r=fixtureRooms.at(-1);r.state='disconnected';r.events.Disconnected();mediaChanges.length=0})()")
    expect(panel.locator('[data-end]')).to_be_visible()
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-mic]')).to_be_visible()
    assert page.evaluate('mediaChanges.length') == 0, 'this way in must not turn on camera/mic'
    expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed', 'false')
    panel.locator('[data-camera]').click()
    expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed', 'true')
    panel.locator('[data-mic]').click()
    expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed', 'true')
    # The lesson recorder follows the call's microphone and takes the sound of remote people only.
    assert page.evaluate('mbLivekitPanel.callAudio()')=={'inCall':True,'mic':True,'tracks':[]}
    assert page.evaluate("""()=>{const t=new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
      const track={kind:'audio',attach(){const a=document.createElement('audio');a.srcObject=new MediaStream([t]);return a},detach(a){a.srcObject=null}};
      const room=fixtureRooms.at(-1),person={identity:'remote',name:'Учасник 1'};
      room.events.TrackSubscribed(track,{},person);const during=mbLivekitPanel.callAudio().tracks[0]===t;
      room.events.TrackUnsubscribed(track);room.events.ParticipantDisconnected(person);return during&&!mbLivekitPanel.callAudio().tracks.length}""")
    page.evaluate('window.mbDialogs.confirm=async()=>false')
    for button in ['data-close','data-leave']:
        panel.locator('['+button+']').click()
        expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed','true')
        expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed','true')
        assert page.evaluate('disconnects')==0
    page.evaluate('window.mbDialogs.confirm=async()=>true')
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
    panel.locator('[data-leave]').click()
    expect(panel.locator('[data-start]')).to_be_visible()
    assert page.evaluate("calls.at(-1)")=='video-stop'
    assert page.evaluate('disconnects') == 1
    page.evaluate("Object.assign(fixture,{owner:false,active:true,allowed:false,generation:'other'})")
    panel.locator('[data-refresh]').click()
    expect(panel.locator('[data-status]')).to_contain_text('підтвердить')
    expect(panel.locator('[data-start]')).to_be_hidden()
    page.evaluate('fixture.allowed=true')
    panel.locator('[data-refresh]').click()
    expect(panel.locator('[data-join]')).to_be_visible()
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-leave]')).to_be_visible()
    page.evaluate('fixture.allowed=false')
    panel.locator('[data-refresh]').click()
    expect(panel.locator('[data-leave]')).to_be_hidden()
    assert page.evaluate('disconnects') == 2
    # A collapsed, closed panel must reopen in a consistent expanded state.
    panel.locator('[data-collapse]').click()
    expect(panel.locator('.mb-lk-body')).to_be_hidden()
    panel.locator('[data-close]').click()
    expect(panel).to_have_count(0)
    page.evaluate("window.mbLivekitPanel.open()")
    expect(panel.locator('.mb-lk-body')).to_be_visible()
    panel.locator('[data-collapse]').click()
    expect(panel.locator('.mb-lk-body')).to_be_hidden()
    panel.locator('[data-close]').click()

    # Delayed commands from a closed panel must not overwrite a new panel.
    page.evaluate("Object.assign(fixture,{owner:true,active:false,allowed:false,generation:''});window.deferAction='video-start';window.mbLivekitPanel.open()")
    expect(panel.locator('[data-start]')).to_be_visible()
    panel.locator('[data-start]').click()
    page.wait_for_function("typeof window.resolveDeferred==='function'")
    panel.locator('[data-close]').click()
    page.evaluate("Object.assign(fixture,{owner:false,active:true,allowed:false,generation:'new'});window.mbLivekitPanel.open()")
    expect(panel.locator('[data-status]')).to_contain_text('підтвердить')
    page.evaluate("resolveDeferred({configured:true,active:true,allowed:true,owner:true,generation:'old',members:[]})")
    expect(panel.locator('[data-status]')).to_contain_text('підтвердить')
    expect(panel.locator('[data-start]')).to_be_hidden()

    # Connect again, then ensure old room events cannot remove new participants.
    page.evaluate("fixture.allowed=true")
    panel.locator('[data-refresh]').click()
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-leave]')).to_be_visible()
    page.evaluate("""() => {
      const current=fixtureRooms.at(-1),old=fixtureRooms.at(-2),peer={identity:'remote-fixture',name:'Учасник 2',trackPublications:new Map()};
      current.events.ParticipantConnected(peer);
      old.events.ParticipantDisconnected(peer);
    }""")
    expect(panel.locator('.mb-lk-tile')).to_have_count(2)
    # A short outage of the board server must not drop a live call.
    status=panel.locator('[data-status]')
    before=page.evaluate('disconnects')
    page.evaluate("window.failRefresh=true")
    panel.locator('[data-refresh]').click()
    expect(status).to_contain_text('Відеозустріч триває')
    expect(panel.locator('[data-leave]')).to_be_visible()
    expect(panel.locator('[data-mic]')).to_be_enabled()
    assert page.evaluate('disconnects') == before
    # One confirmed check starts the allowance again.
    page.evaluate("window.failRefresh=false;window.realNow=Date.now;Date.now=()=>realNow()+59000")
    panel.locator('[data-refresh]').click()
    expect(status).to_have_text('Ви у відеозустрічі.')
    page.evaluate("window.failRefresh=true;Date.now=()=>realNow()+118000")
    panel.locator('[data-refresh]').click()
    expect(status).to_contain_text('Відеозустріч триває')
    # Access that stays unconfirmed for a minute fails closed.
    page.evaluate("Date.now=()=>realNow()+179000")
    panel.locator('[data-refresh]').click()
    expect(status).to_contain_text('Не підтверджено')
    expect(panel.locator('[data-leave]')).to_be_hidden()
    expect(panel.locator('[data-join]')).to_be_hidden()
    assert page.evaluate('disconnects') == before+1
    # An explicit refusal by the server ends the call at once.
    page.evaluate("Date.now=realNow;window.failRefresh=false")
    panel.locator('[data-refresh]').click()
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-mic]')).to_be_visible()
    page.evaluate("window.failRefresh=true;window.failCode=403")
    panel.locator('[data-refresh]').click()
    expect(status).to_contain_text('Не підтверджено')
    expect(panel.locator('[data-leave]')).to_be_hidden()
    assert page.evaluate('disconnects') == before+2

    # During a reconnect a live microphone can be muted, and nothing can be turned on.
    page.evaluate("window.failRefresh=false;window.failCode=0")
    panel.locator('[data-refresh]').click()
    panel.locator('[data-quiet]').click()
    panel.locator('[data-mic]').click()
    expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed','true')
    page.evaluate("(()=>{const r=fixtureRooms.at(-1);r.state='signalReconnecting';r.events.SignalReconnecting()})()")
    expect(status).to_contain_text('Відновлюємо')
    expect(panel.locator('[data-join]')).to_be_hidden()
    expect(panel.locator('[data-camera]')).to_be_disabled()
    panel.locator('[data-mic]').click()
    expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed','false')
    expect(panel.locator('[data-mic]')).to_be_disabled()
    page.evaluate("(()=>{const r=fixtureRooms.at(-1);r.state='connected';r.events.Reconnected()})()")
    expect(status).to_have_text('Ви у відеозустрічі.')
    expect(panel.locator('[data-mic]')).to_be_enabled()

    # Device errors name the device and the cause.
    for name,text in [('NotAllowedError','заборонив камеру'),('NotFoundError','Камеру не знайдено'),('NotReadableError','Камера зайнята')]:
        page.evaluate("name=>window.cameraError=name",name)
        panel.locator('[data-camera]').click()
        expect(status).to_contain_text(text)
    page.evaluate("window.cameraError=null")

    # The reason for a drop stays visible after the next access check.
    for reason,text in [('SIGNAL_CLOSE','перервався'),('DUPLICATE_IDENTITY','іншій вкладці')]:
        page.evaluate("reason=>{const r=fixtureRooms.at(-1);r.state='disconnected';r.events.Disconnected(LivekitClient.DisconnectReason[reason])}",reason)
        expect(status).to_contain_text(text)
        panel.locator('[data-refresh]').click()
        expect(panel.locator('[data-join]')).to_be_enabled()
        expect(status).to_contain_text(text)
        panel.locator('[data-quiet]').click()
        expect(status).to_contain_text('Ви у відеозустрічі')
    # It must not hide the invitation to a later meeting.
    page.evaluate("(()=>{const r=fixtureRooms.at(-1);r.state='disconnected';r.events.Disconnected(LivekitClient.DisconnectReason.ROOM_DELETED);fixture.generation+='-next'})()")
    panel.locator('[data-refresh]').click()
    expect(status).to_contain_text('Можна увійти')
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-mic]')).to_be_visible()
    panel.locator('[data-leave]').click()
    expect(panel.locator('[data-join]')).to_be_enabled()

    # A delayed camera permission completion after closing must turn old media off.
    page.evaluate("window.deferCamera=true")
    panel.locator('[data-refresh]').click()
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-camera]')).to_be_visible()
    panel.locator('[data-camera]').click()
    page.wait_for_function("typeof window.resolveCamera==='function'")
    panel.locator('[data-close]').click()
    page.evaluate("resolveCamera()")
    page.wait_for_function("mediaChanges.at(-1)?.[0]==='camera' && mediaChanges.at(-1)?.[1]===false")
    assert not page.evaluate("fixtureRooms.at(-1).localParticipant.isCameraEnabled")

    # A confirmation from an old panel cannot end a different/new meeting.
    page.evaluate("Object.assign(fixture,{owner:true,active:true,allowed:true,generation:'last'});window.mbDialogs.confirm=()=>new Promise(resolve=>window.resolveEndConfirm=resolve);window.mbLivekitPanel.open()")
    expect(panel.locator('[data-end]')).to_be_visible()
    before=page.evaluate("calls.filter(a=>a==='video-stop').length")
    panel.locator('[data-end]').click()
    page.wait_for_function("typeof window.resolveEndConfirm==='function'")
    panel.locator('[data-close]').click()
    page.evaluate("Object.assign(fixture,{owner:false,allowed:false,generation:'other-new'});window.mbLivekitPanel.open()")
    expect(panel.locator('[data-status]')).to_contain_text('підтвердить')
    page.evaluate("resolveEndConfirm(true)")
    assert page.evaluate("calls.filter(a=>a==='video-stop').length")==before
    panel.locator('[data-close]').click()
    expect(panel).to_have_count(0)
    assert not errors, errors
    # HTTPS fixture only. No network, screen capture, account or Cloud project.
    page.route('https://mathboard-livekit-preview.pages.dev/**',lambda route:route.fulfill(status=200,body='<main></main>',content_type='text/html'))
    page.route('**/camera-view.js',lambda r:r.fulfill(path=str(ROOT/'camera-view.js'),content_type='application/javascript'))
    page.goto('https://mathboard-livekit-preview.pages.dev/')
    page.add_script_tag(path=str(ROOT / 'action-dialogs.js'))
    confirm=page.locator('#mb-action-dialog[open]')
    def accept_exit():
        expect(confirm).to_be_visible()
        expect(confirm.locator('p')).to_contain_text(re.compile('Вийти з відеоуроку|Завершити відеоурок'))
        confirm.locator('.mb-action-primary').click()
        expect(confirm).to_have_count(0)
    page.evaluate("""() => {
      const url='wss://fixture-123.livekit.cloud';
      window.conf={active:true,owner:true,allowed:true,configured:true,canShareScreen:true,boardDemo:true,cloud:true,cloudUrl:url,generation:'session'};
      window.mediaChanges=[];window.connects=[];window.fallback=0;
      window.mbGoogleMeet={available:()=>true,open:()=>fallback++};
      window.mbRoomVideo={available:()=>true,async request(action,d){
        if(action==='video-state')return structuredClone(conf);
        if(action==='video-stop'){window.stops=(window.stops||0)+1;return {...conf,active:false}}
        if(action!=='video-token'||d?.generation!==conf.generation)throw Error('Unexpected request');
        return {url:window.badUrl||url,token:'mock',generation:conf.generation};
      }};
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:()=>{throw Error('no real capture')}});
      window.LivekitClient={RoomEvent:{},Room:class {
        constructor(){
          window.current=this;this.remoteParticipants=new Map();
          this.localParticipant={identity:'owner',isScreenShareEnabled:false,setScreenShareEnabled:async(on,options)=>{
            if(on&&options.audio!==false)throw Error('Unexpected audio');
            if(on&&window.delayShare)await new Promise(resolve=>window.finishShare=resolve);
            this.localParticipant.isScreenShareEnabled=on;mediaChanges.push(on);
          }};
        }
        on(){return this}
        async connect(url){connects.push(url);this.state='connected'}
        async disconnect(){this.state='disconnected'}
      }};
    }""")
    page.add_script_tag(path=str(ROOT / 'livekit-video.js'))
    page.evaluate('window.mbLivekitPanel.open()')
    expect(panel.locator('[data-board-demo]')).to_be_visible()
    expect(panel.locator('[data-privacy]')).to_be_visible()
    expect(panel.locator('[data-privacy] a')).to_have_attribute('href','/privacy#video')
    expect(panel.locator('[data-usage]')).to_be_visible()
    expect(panel.locator('[data-backup]')).to_be_visible()
    assert page.evaluate('fallback')==0
    panel.locator('[data-backup]').click()
    assert page.evaluate('fallback')==1
    for bad in ['ws://127.0.0.1:7880','wss://other.livekit.cloud','wss://fixture-123.livekit.cloud.evil.example','wss://fixture-123.livekit.cloud/path']:
        page.evaluate('url=>window.badUrl=url',bad)
        panel.locator('[data-quiet]').click()
        expect(panel.locator('[data-status]')).to_contain_text('Не підтверджено')
        assert page.evaluate('connects.length')==0
    page.evaluate('window.badUrl=null')
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-privacy]')).to_be_hidden()
    expect(panel.locator('[data-board-demo]')).to_be_visible()
    expect(panel.locator('[data-share]')).to_have_attribute('aria-pressed','false')
    assert page.evaluate('mediaChanges.length')==0
    for width,height in [(360,640),(768,1024),(1366,900)]:
        page.set_viewport_size({'width':width,'height':height})
        panel.locator('[data-share]').click()
        expect(panel.locator('[data-share]')).to_have_attribute('aria-pressed','true')
        panel.locator('[data-collapse]').click()
        stop=panel.locator('[data-stop-share]')
        expect(stop).to_be_visible()
        expect(panel.locator('[data-mic]')).to_be_visible()
        expect(panel.locator('[data-camera]')).to_be_visible()
        assert panel.bounding_box()['width']<=52
        assert not confirm.count()
        panel.locator('[data-close]').click()
        expect(confirm).to_be_visible()
        page.keyboard.press('Escape')
        expect(confirm).to_have_count(0)
        expect(stop).to_be_visible()
        assert page.evaluate('current.localParticipant.isScreenShareEnabled')
        bounds=stop.bounding_box()
        assert bounds['x']>=0 and bounds['x']+bounds['width']<=width+1
        stop.click()
        expect(stop).to_be_hidden()
        panel.locator('[data-collapse]').click()
    assert page.evaluate('mediaChanges')==[True,False]*3
    panel.locator('[data-leave]').click()
    expect(confirm).to_be_visible()
    confirm.get_by_text('Скасувати',exact=True).click()
    expect(panel.locator('[data-leave]')).to_be_visible()
    panel.locator('[data-leave]').click()
    accept_exit()
    expect(panel.locator('[data-leave]')).to_be_hidden()
    page.evaluate("Object.assign(conf,{owner:false,canShareScreen:false})")
    panel.locator('[data-refresh]').click()
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-camera]')).to_be_visible()
    expect(panel.locator('[data-share]')).to_be_hidden()
    expect(panel.locator('[data-usage]')).to_be_hidden()
    panel.locator('[data-leave]').click()
    expect(confirm).to_be_visible()
    confirm.get_by_text('Скасувати',exact=True).click()
    expect(panel.locator('[data-leave]')).to_be_visible()
    panel.locator('[data-leave]').click()
    accept_exit()
    expect(panel.locator('[data-leave]')).to_be_hidden()
    page.evaluate("Object.assign(conf,{owner:true,canShareScreen:true});window.delayShare=true")
    panel.locator('[data-refresh]').click()
    panel.locator('[data-quiet]').click()
    panel.locator('[data-share]').click()
    page.wait_for_function("typeof window.finishShare==='function'")
    panel.locator('[data-close]').click()
    accept_exit()
    page.evaluate('finishShare()')
    page.wait_for_function('mediaChanges.length===8&&mediaChanges.at(-1)===false')
    # Missing SDK must not allocate a Cloud room or leave a rejected loader cached.
    page.route("**/vendor/livekit-client.umd.js",lambda route:route.abort())
    page.evaluate('''() => {
      window.clientMock=window.LivekitClient;delete window.LivekitClient;
      Object.assign(conf,{active:false,generation:''});window.starts=0;window.tokens=0;
      const request=window.mbRoomVideo.request;
      window.mbRoomVideo.request=async (action,d)=>{
        if(action==='video-start'){starts++;return {...conf,active:true,generation:'next'}}
        if(action==='video-token')tokens++;
        return request(action,d);
      };
      window.mbLivekitPanel.open();
    }''')
    # A browser without direct calls needs the SDK at once.
    page.evaluate('window.savedPeer=window.RTCPeerConnection;window.RTCPeerConnection=undefined')
    panel.locator('[data-start]').click()
    expect(panel.locator('[data-status]')).to_contain_text('Модуль LiveKit')
    assert page.evaluate('starts')==0
    # Others start without it: the Cloud room appears with the first pass, and no SDK means no pass.
    page.evaluate('window.RTCPeerConnection=savedPeer;0')
    panel.locator('[data-start]').click()
    expect(panel.locator('[data-join]')).to_be_visible()
    assert page.evaluate('starts')==1
    page.evaluate("Object.assign(conf,{active:true,allowed:true,generation:'next'})")
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-status]')).to_contain_text('Модуль LiveKit')
    assert page.evaluate('tokens')==0
    page.evaluate('window.LivekitClient=clientMock')
    panel.locator('[data-quiet]').click()
    expect(panel.locator('[data-leave]')).to_be_visible()
    panel.locator('[data-close]').click()
    assert not errors,errors
    print('PASS confirm or cancel leave, Escape preserves sharing, collapsed mic and camera controls')
    print('PASS Cloud panel mock: pinned endpoint, manual Meet, explicit owner screen share, collapsed stop, delayed capture cleanup')
    browser.close()
print('PASS LiveKit left dock: owner admission, muted join, explicit camera/mic, collapse, viewport, stop, revoked access, stale commands and delayed media cleanup')
