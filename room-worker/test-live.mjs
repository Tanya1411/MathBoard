import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const realResponse=globalThis.Response;
// Node lacks Cloudflare's 101 Response and WebSocketPair. Simulate just those runtime primitives.
globalThis.Response=class extends realResponse{constructor(body,opts={}){if(opts.status===101){super(null,{status:200,headers:opts.headers});Object.defineProperty(this,'status',{value:101});this.webSocket=opts.webSocket}else super(body,opts)}};
class Socket{readyState=1;messages=[];send(m){if(this.readyState!==1)throw Error('closed');this.messages.push(JSON.parse(m))}serializeAttachment(a){this.a=structuredClone(a)}deserializeAttachment(){return structuredClone(this.a)}close(){this.readyState=3}}
globalThis.WebSocketPair=class{constructor(){this[0]=new Socket();this[1]=new Socket()}};
const data=new Map(),sockets=[];const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{if(typeof k==='string')data.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))data.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>data.clear()};let lock=Promise.resolve();const ctx={storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p},getWebSockets:()=>sockets.filter(s=>s.readyState===1),acceptWebSocket:s=>sockets.push(s)};const room=new Room(ctx);const origin='https://mathboard.example';const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:'test-key-not-real-123456789',ROOMS:{idFromName:x=>x,get:()=>({fetch:(url,opts)=>room.fetch(url instanceof Request?url:new Request(url,opts))})}};
async function call(body,expect=200){let r=await worker.fetch(new Request('https://worker.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);assert.equal(r.status,expect);return r.json()}
async function open(id,ticket,expect=101,from=origin){const r=await worker.fetch(new Request('https://worker.example/api/rooms/ws/'+id,{headers:{Origin:from,Upgrade:'websocket','Sec-WebSocket-Protocol':'mb-room-v1, ticket.'+ticket}}),env);assert.equal(r.status,expect);if(expect===101){assert.equal(r.headers.get('Sec-WebSocket-Protocol'),'mb-room-v1');return sockets.at(-1)}}
const a=await call({action:'create',teacherToken:(await signTeacherSession('fixture-account',env.ROOM_CREATE_KEY)).teacherToken},201),owner={room:a.room,token:a.token};const b=await call({action:'join',room:a.room,token:a.invite}),guest={room:a.room,token:b.token};
await call({action:'socket-ticket',room:a.room,token:a.invite},403);
const t=(await call({action:'socket-ticket',...owner})).ticket;await open(a.room,t,403,'https://other.example');const wa=await open(a.room,t);await open(a.room,t,403);
const tg=(await call({action:'socket-ticket',...guest})).ticket;const wb=await open(a.room,tg);assert.equal(wb.messages[0].type,'ready');assert.notEqual(wb.a.id,wa.a.id);
const raw=JSON.stringify({pi:0,pages:[[{_id:1,type:'line'}]]});await call({action:'board-write',...owner,base:0,raw});assert.equal(wb.messages.at(-1).type,'revision');assert.equal(wb.messages.at(-1).revision,1);
await room.webSocketMessage(wa,JSON.stringify({type:'cursor',x:11,y:22,page:0,revision:1,label:'spoof',id:wb.a.id}));assert.equal(wb.messages.at(-1).label,'Власник');assert.equal(wb.messages.at(-1).id,wa.a.id);assert.equal(wb.messages.at(-1).x,11);
let n=wb.messages.length;await room.webSocketMessage(wa,JSON.stringify({type:'cursor',x:20,y:30,page:0,revision:1}));assert.equal(wb.messages.length,n);
const old=Date.now;let clock=old();Date.now=()=>clock+500;try{await room.webSocketMessage(wa,JSON.stringify({type:'cursor',page:0,x:1e8,y:0,revision:1}));assert.equal(wb.messages.length,n);await room.webSocketMessage(wa,JSON.stringify({type:'cursor',hide:true}));assert.equal(wb.messages.at(-1).type,'cursor-hide');}finally{Date.now=old}
// A participant controls their own alias only through the authenticated HTTP action.
const peer=await call({action:'join',room:a.room,token:a.invite});
const peerAuth={room:a.room,token:peer.token};
await call({action:'alias-set',...peerAuth,alias:'Оріон'});
const wc=await open(a.room,(await call({action:'socket-ticket',...peerAuth})).ticket);
const point={type:'cursor',page:0,revision:1,x:12,y:23,alias:'Підміна',label:'Власник',owner:true};
await room.webSocketMessage(wc,JSON.stringify(point));
assert.equal(wa.messages.at(-1).alias,'Оріон');
assert.equal(wb.messages.at(-1).alias,undefined);
for(const alias of ['Сокіл','Мрія','']){
 await call({action:alias==='Сокіл'?'edit-request':'alias-set',...guest,alias,requested:true});
 clock+=500;Date.now=()=>clock;
 try{await room.webSocketMessage(wb,JSON.stringify(point))}finally{Date.now=old}
 const publicPoint={type:'cursor',id:wb.a.id,label:'Учасник 1',page:0,revision:1,x:12,y:23};
 assert.deepEqual(wc.messages.at(-1),publicPoint);
 assert.deepEqual(wa.messages.at(-1),alias?{...publicPoint,alias}:publicPoint);
}
assert.ok(wc.messages.every(m=>!Object.hasOwn(m,'alias')));
await call({action:'leave',...peerAuth});
console.log('PASS cursor aliases only reach owner on connect, request, rename and removal');
await call({action:'role-set',...owner,id:wb.a.id,role:'editor'});assert.equal(wb.messages.at(-1).type,'policy');
await call({action:'mode-set',...owner,mode:'demo'});assert.equal(wb.messages.at(-1).type,'policy');assert.equal((await call({action:'board-read',...guest})).canEdit,false);
const view={x:-140.5,y:92,w:900,h:450},move={type:'presenter-view',page:0,revision:1,view};
const countA=wa.messages.length,countB=wb.messages.length;
await room.webSocketMessage(wb,JSON.stringify({...move,owner:true}));
assert.equal(wa.messages.length,countA);
await room.webSocketMessage(wa,JSON.stringify({...move,view:{...view,w:0}}));
assert.equal(wb.messages.length,countB);
await room.webSocketMessage(wa,JSON.stringify({...move,view:{...view,extra:'omit'}}));
assert.deepEqual(wb.messages.at(-1),move);
await room.webSocketMessage(wa,JSON.stringify(move));
assert.equal(wb.messages.length,countB+1);
assert.equal((await call({action:'board-read',...guest,known:1})).presenterView,null);
const page={action:'page-set',base:1,page:0,view};
await call({...page,...guest},403);
for(const bad of [null,[],{...view,x:1e8},{...view,w:-4},{...view,h:1e9},{...view,y:'3'}])await call({...page,...owner,view:bad},400);
await call({...page,...owner,base:0},409);
await call({...page,...owner});
assert.equal(wb.messages.at(-1).type,'policy');
const saved=await call({action:'board-read',...guest,known:1});
assert.deepEqual(saved.presenterView,view);
assert.equal(saved.revision,1);assert.equal(saved.raw,undefined);
const settledCount=wb.messages.length;
await call({...page,...owner});
assert.equal(wb.messages.length,settledCount);
await call({action:'mode-set',...owner,mode:'edit'});
// Whoever writes, everybody on a shared board goes on seeing the teacher's place.
const shared=await call({action:'board-read',...guest});assert.equal(shared.presenterView,null);assert.equal(shared.together,true);
const editCount=wb.messages.length;
Date.now=()=>old()+1000;
try{await room.webSocketMessage(wa,JSON.stringify(move));}finally{Date.now=old}
assert.deepEqual(wb.messages.slice(editCount),[move]);
await call({...page,...guest},403);
assert.equal((await call({...page,...owner,by:'tablet1'})).presenterBy,'tablet1');
assert.equal((await call({...page,...owner,view:{...view,x:view.x+5},by:'<b>'})).presenterBy,'');
assert.deepEqual((await call({action:'board-read',...guest})).presenterView,{...view,x:view.x+5});
console.log('PASS teacher navigation, live throttling, validated final viewport, no extra revisions, role and mode guards');
// A line is relayed while it is written, only for people who may write, and never stored.
const stroke={type:'ink',n:1,page:0,t:'pen',color:'#1d2433',size:3,from:0,p:[200,400,20,-20]};
const relayed=()=>wb.messages.filter(m=>m.type.startsWith('ink'));
await room.webSocketMessage(wa,JSON.stringify({...stroke,label:'spoof',id:wb.a.id,extra:1}));
assert.deepEqual(relayed().at(-1),{type:'ink',id:wa.a.id,n:1,page:0,t:'pen',color:'#1d2433',size:3,from:0,p:[200,400,20,-20],owner:true});
await room.webSocketMessage(wa,JSON.stringify({...stroke,cursor:true,end:true}));
assert.equal(relayed().at(-1).label,'Власник');assert.equal(relayed().at(-1).end,true);
let relayCount=relayed().length;
for(const bad of [{t:'img'},{color:'url(x)'},{size:0},{size:1e4},{p:[1]},{p:[1,'2']},{p:Array(402).fill(1)},{page:-1},{page:100},{n:0},{from:-1}])
 await room.webSocketMessage(wa,JSON.stringify({...stroke,...bad}));
assert.equal(relayed().length,relayCount);
const fromPupil=()=>wa.messages.filter(m=>m.type==='ink').length;
await room.webSocketMessage(wb,JSON.stringify(stroke));assert.equal(fromPupil(),1);
await call({action:'role-set',...owner,id:wb.a.id,role:'viewer'});
await room.webSocketMessage(wb,JSON.stringify({...stroke,n:2}));assert.equal(fromPupil(),1);
await call({action:'role-set',...owner,id:wb.a.id,role:'editor'});
await call({action:'mode-set',...owner,mode:'demo'});
await room.webSocketMessage(wb,JSON.stringify({...stroke,n:3}));assert.equal(fromPupil(),1);
await call({action:'mode-set',...owner,mode:'edit'});
await room.webSocketMessage(wa,JSON.stringify({type:'ink-saved',n:1,revision:2}));assert.deepEqual(relayed().at(-1),{type:'ink-saved',id:wa.a.id,n:1,revision:2});
const words={type:'ink-text',n:4,page:0,x:10,y:20.5,text:'Обчисліть √(16)',look:{color:'#1d2433',fs:24,ff:'px "Trebuchet MS",sans-serif',b:1,extra:1},runs:[[3,{color:'#d92d20'}],[11,null]],edits:7,width:300};
const seen=relayed().length;
await room.webSocketMessage(wa,JSON.stringify({...words,label:'spoof'}));
assert.deepEqual(relayed().at(-1),{...words,id:wa.a.id,owner:true,look:{color:'#1d2433',fs:24,ff:'px "Trebuchet MS",sans-serif',b:1}});
for(const bad of [{text:5},{x:1e9},{look:{fs:24}},{look:{color:'red',fs:24}},{runs:[[0,null]]},{runs:'x'},{page:-1}])await room.webSocketMessage(wa,JSON.stringify({...words,...bad}));
assert.equal(relayed().length,seen+1);
const turned={type:'ink-turn',n:6,page:0,item:12,deg:240};
await room.webSocketMessage(wa,JSON.stringify({...turned,extra:1,id:wb.a.id}));assert.deepEqual(relayed().at(-1),{...turned,id:wa.a.id,owner:true});
relayCount=relayed().length;
for(const bad of [{item:0},{item:'12'},{deg:360},{deg:-1},{deg:1.5},{page:-1},{n:0}])await room.webSocketMessage(wa,JSON.stringify({...turned,...bad}));
assert.equal(relayed().length,relayCount);
await call({action:'role-set',...owner,id:wb.a.id,role:'viewer'});
let turns=wa.messages.filter(m=>m.type==='ink-turn').length;await room.webSocketMessage(wb,JSON.stringify(turned));assert.equal(wa.messages.filter(m=>m.type==='ink-turn').length,turns,'a viewer turns nothing');
await call({action:'role-set',...owner,id:wb.a.id,role:'editor'});
relayCount=relayed().length;
for(let i=0;i<60;i++)await room.webSocketMessage(wa,JSON.stringify({...stroke,n:5}));
assert.ok(relayed().length-relayCount<45,'a flood is cut');
assert.equal(wa.readyState,1);assert.equal(JSON.stringify([...data.values()]).includes('"p":[200'),false);
console.log('PASS live lines: relay, server identity, validation, permissions, flood limit, nothing stored');
// The teacher's video: only the owner leads, nothing but the known fields is passed on, nothing is stored.
const film={type:'video',item:12,n:1766000000000,page:0,v:'dQw4w9WgXcQ',at:12.5,play:true},films=ws=>ws.messages.filter(m=>m.type==='video');
await room.webSocketMessage(wb,JSON.stringify({...film,owner:true}));assert.equal(films(wa).length,0);
for(const bad of [{item:0},{n:'1'},{page:-1},{v:'"><script>'},{v:'short'},{at:-1},{at:'5'},{at:undefined}])await room.webSocketMessage(wa,JSON.stringify({...film,...bad}));
assert.equal(films(wb).length,0);
await room.webSocketMessage(wa,JSON.stringify({...film,extra:'omit'}));assert.deepEqual(films(wb),[film]);assert.equal(films(wa).length,0);
await room.webSocketMessage(wa,JSON.stringify(film));assert.equal(films(wb).length,1,'a flood is cut');
const {at:_at,play:_play,...ended}=film;await room.webSocketMessage(wa,JSON.stringify({...ended,close:true}));assert.deepEqual(films(wb).at(-1),{...ended,close:true});
assert.equal(JSON.stringify([...data.values()]).includes(film.v),false);
console.log('PASS video: owner only, validation, flood limit, closing, nothing stored');
// Where a pupil is looking: only the teacher learns it, also one who connects later; nothing is stored.
const placesOf=ws=>ws.messages.filter(m=>m.type==='place'),spot={type:'place',page:0,view:{x:10,y:20,w:300,h:200}};
assert.equal(wa.messages[0].place,true);
const wd=await open(a.room,(await call({action:'socket-ticket',...(await call({action:'join',room:a.room,token:a.invite}).then(j=>({room:a.room,token:j.token})))})).ticket);
await room.webSocketMessage(wb,JSON.stringify({...spot,id:wa.a.id,label:'Власник',view:{...spot.view,extra:'omit'}}));
assert.deepEqual(placesOf(wa),[{type:'place',id:wb.a.id,label:'Учасник 1',alias:'',page:0,view:spot.view}]);
assert.equal(placesOf(wd).length,0,'other pupils do not learn it');
await room.webSocketMessage(wa,JSON.stringify(spot));assert.equal(placesOf(wa).length,1,'the teacher has no place to tell');
for(const bad of [{page:-1},{page:100},{view:null},{view:{...spot.view,w:0}},{view:{...spot.view,x:'1'}}]){wb.a.places=5;await room.webSocketMessage(wb,JSON.stringify({...spot,...bad}))}
assert.equal(placesOf(wa).length,1);
await call({action:'alias-set',...guest,alias:'Мрія'});assert.equal(placesOf(wa).at(-1).alias,'Мрія');
// The teacher renames a pupil: the pupil, the places and the cursor follow. Nobody else may do it.
await call({action:'alias-set',...owner,alias:'Оля'},400);await call({action:'alias-set',...owner,id:wa.a.id,alias:'Оля'},400);await call({action:'alias-set',...owner,id:wb.a.id,alias:'<no>'},400);
await call({action:'alias-set',...guest,id:wa.a.id,alias:'Мрія'});
assert.deepEqual(await call({action:'alias-set',...owner,id:wb.a.id,alias:' Оля  К. '}),{id:wb.a.id,alias:'Оля К.'});
assert.equal((await call({action:'status',...guest})).myAlias,'Оля К.');assert.equal(placesOf(wa).at(-1).alias,'Оля К.');assert.equal(wb.a.alias,'Оля К.');
await call({action:'alias-set',...owner,id:wb.a.id,alias:'Мрія'});
await room.webSocketMessage(wb,JSON.stringify({type:'place',follow:true,page:3}));
assert.deepEqual(placesOf(wa).at(-1),{type:'place',id:wb.a.id,label:'Учасник 1',alias:'Мрія',follow:true});
const told=placesOf(wa).length;for(let i=0;i<20;i++)await room.webSocketMessage(wb,JSON.stringify(spot));
assert.ok(placesOf(wa).length-told<=5,'a flood is cut');
const again=await open(a.room,(await call({action:'socket-ticket',...owner})).ticket);
assert.deepEqual(placesOf(again).map(m=>[m.id,m.page]),[[wb.a.id,0]],'a teacher who returns learns the places');
wd.readyState=3;room.webSocketClose(wd);assert.equal(placesOf(again).length,1);
assert.equal(JSON.stringify([...data.values()]).includes('"w":300'),false);
console.log('PASS places of pupils: teacher only, validation, alias, flood limit, reconnection, nothing stored');
await room.webSocketMessage(again,'{"type":"ping"}');assert.equal(again.messages.at(-1).type,'pong');
const expired=(await call({action:'socket-ticket',...guest})).ticket;Date.now=()=>old()+31000;try{await open(a.room,expired,403)}finally{Date.now=old}
await call({action:'leave',...guest});assert.equal(wb.readyState,3);room.webSocketClose(wb);assert.deepEqual(placesOf(again).at(-1),{type:'place',id:wb.a.id,gone:true});await call({action:'close',...owner});assert.equal(again.readyState,3);assert.equal(data.size,0);
console.log('PASS: origin, one-time ticket, expiry, invitation denial, revision notification, cursor coordinates, server identity, throttling, invalid coordinates, hide, heartbeat, leave/close cleanup (mock runtime)');
