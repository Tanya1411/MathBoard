// Run the actual Worker behind Playwright routes with disposable, in-memory rooms.
// No listening socket, credentials from the environment, external API or media calls.
import {createInterface} from 'node:readline';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import worker,{Room,signTeacherSession} from '../room-worker/worker.mjs';
const origin='https://mathboard.example', rooms=new Map();
// Node has no server side of a WebSocket: keep what the room sends until the test collects it.
const RealResponse=globalThis.Response,outbox=[],sockets=new Map();
globalThis.Response=class extends RealResponse{constructor(body,opts={}){super(opts.status===101?null:body,opts.status===101?{status:200,headers:opts.headers}:opts);if(opts.status===101)this.webSocket=opts.webSocket}};
class Socket{
 readyState=1;
 send(data){if(this.readyState!==1)throw Error('closed');outbox.push({socket:this.key,data})}
 serializeAttachment(a){this.saved=structuredClone(a)}deserializeAttachment(){return structuredClone(this.saved)}
 close(){if(this.readyState===1){this.readyState=3;outbox.push({socket:this.key,closed:true})}}
}
globalThis.WebSocketPair=class{constructor(){this[0]={};this[1]=new Socket()}};
const maps=new Map();
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:'test-only-in-memory-0123456789',GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',ROOMS:{
 idFromName:id=>id,
 get(id){
  if(!rooms.has(id)){
   const map=new Map();maps.set(id,map);
   const storage={
    get:async key=>structuredClone(map.get(key)),
    async put(key,value){
     if(typeof key==='string')map.set(key,structuredClone(value));
     else for(const [k,v] of Object.entries(key))map.set(k,structuredClone(v));
    },
    delete:async keys=>{for(const key of [keys].flat())map.delete(key)},
    list:async({prefix=''}={})=>new Map([...map].filter(([key])=>key.startsWith(prefix)).map(([key,v])=>[key,structuredClone(v)])),
    setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()
   };
   let lock=Promise.resolve();const accepted=[];
   rooms.set(id,new Room({storage,acceptWebSocket:s=>accepted.push(s),getWebSockets:()=>accepted.filter(s=>s.readyState===1),blockConcurrencyWhile(fn){
    const next=lock.then(fn);lock=next.catch(()=>{});return next;
   }},env));
  }
  return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))};
 }
}};
// Google answers with the public half of a disposable key; everything else stays offline.
const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',keys.publicKey),kid:'fixture'},b64=d=>Buffer.from(JSON.stringify(d)).toString('base64url');
// Telegram is a list of sent messages; the bot exists only after fixture-telegram.
const telegram=[];let hook=null;
const livekit=[];
globalThis.fetch=async(url,o)=>{
 if(String(url).startsWith('https://fixture.livekit.cloud/twirp/')){livekit.push(String(url).split('/').at(-1));return Response.json({})}
 if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
 const method=env.TELEGRAM_BOT_TOKEN&&String(url).startsWith('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/')&&String(url).split('/').at(-1);
 if(method==='getMe')return Response.json({ok:true,result:{username:'fixture_bot'}});
 if(method==='setWebhook'){hook=JSON.parse(o.body);return Response.json({ok:true})}
 if(method==='answerCallbackQuery')return Response.json({ok:true});
 if(method==='sendMessage'){telegram.push(JSON.parse(o.body));return Response.json({ok:true})}
 throw Error('External requests disabled');
};
async function googleCredential(who){
 const iat=Math.floor(Date.now()/1000),body=b64({alg:'RS256',kid:'fixture'})+'.'+b64({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub:who,name:who,email:'fixture@example.com',email_verified:true,iat,exp:iat+3600});
 return body+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(body))).toString('base64url');
}
// Calls through Cloudflare Realtime: a page of the same browser stands in for the media service.
async function realtimeRelay(){
 const jobs=[],answers=new Map();let waiting=null,n=0;
 const hand=()=>{if(waiting&&jobs.length){const res=waiting;waiting=null;res.end(JSON.stringify(jobs.shift()))}};
 const server=createServer(async(req,res)=>{
  if(req.url==='/next'){waiting=res;setTimeout(()=>{if(waiting===res){waiting=null;res.end('{}')}},5000);return hand()}
  if(req.url==='/done'){let text='';for await(const part of req)text+=part;const {key,...answer}=JSON.parse(text);answers.get(key)?.(answer);answers.delete(key);return res.end()}
  res.setHeader('Content-Type','text/html');res.end(readFileSync(new URL('./realtime-relay.html',import.meta.url)));
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));server.unref();
 Object.assign(env,{ALLOWED_ORIGIN:'https://127.0.0.1:9000',REALTIME_APP_ID:'fixture-app',REALTIME_APP_SECRET:'fixture-secret-0123456789abcdef',
  REALTIME_TEST_TRANSPORT:async(url,init)=>{
   const key=++n,path=new URL(url).pathname;
   const answer=await new Promise(done=>{answers.set(key,done);jobs.push({key,path,body:init.body&&JSON.parse(init.body)});hand()});
   return Response.json(answer.body,{status:answer.status});
  }});
 return 'http://127.0.0.1:'+server.address().port+'/';
}
// Tests of lasting boards move the server's clock instead of waiting for a week.
const now=Date.now;let shift=0;Date.now=()=>now()+shift;
for await(const line of createInterface({input:process.stdin})){
 const body=JSON.parse(line);
 if(body.action==='fixture-clock'){shift=body.ms;process.stdout.write('{"status":200,"body":{}}\n');continue}
 if(body.action==='fixture-owner'){env.OWNER_CODES=body.code;process.stdout.write('{"status":200,"body":{}}\n');continue}
 // LiveKit Cloud answers every request of the server, and the test sees which ones were made.
 if(body.action==='fixture-livekit'){
  Object.assign(env,{ALLOWED_ORIGIN:'https://mathboard.pp.ua',LIVEKIT_MODE:'cloud',LIVEKIT_ENABLED:'true',LIVEKIT_URL:'wss://fixture.livekit.cloud',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'synthetic-only-01234567890123456789'});
  process.stdout.write(JSON.stringify({status:200,body:{asked:livekit.splice(0)}})+'\n');continue;
 }
 if(body.action==='fixture-realtime'){process.stdout.write(JSON.stringify({status:200,body:{relay:await realtimeRelay()}})+'\n');continue}
 if(body.action==='fixture-telegram'){
  env.TELEGRAM_BOT_TOKEN='123456789:'+'A'.repeat(35);
  let reply;
  if(body.press)reply=await worker.fetch(new Request(hook.url,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':hook.secret_token},body:JSON.stringify({callback_query:{id:'1',data:body.press,message:{message_id:1,chat:{id:body.chat,type:'private'}}}})}),env);
  if(body.text)await worker.fetch(new Request(hook.url,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':hook.secret_token},body:JSON.stringify({message:{chat:{id:body.chat,type:'private'},text:body.text}})}),env);
  if(body.alarm)for(const [id,room] of rooms)if(id.startsWith('reminders:'))await room.alarm();
  process.stdout.write(JSON.stringify({status:200,body:{messages:telegram.splice(0),...(reply?.status===200?{reply:await reply.json().catch(()=>null)}:{}),stored:JSON.stringify([...maps].filter(([id])=>id.startsWith('remind')).map(([id,map])=>[id,...map]))}})+'\n');continue;
 }
 // A board as the previous version of the Worker stored it: whole, with photos and points inside.
 if(body.action==='fixture-old-board'){await rooms.get(body.room).storage.put('board',{revision:body.revision,raw:body.raw,at:1,by:'Власник',kind:'edit',mergeFloor:0,history:[]});process.stdout.write('{"status":200,"body":{}}\n');continue}
 if(body.action==='fixture-usage'){const map=maps.get(body.room);process.stdout.write(JSON.stringify({status:200,body:{photos:[...map.keys()].filter(k=>k.startsWith('image:')).length,board:map.get('board').bytes}})+'\n');continue}
 if(body.action==='fixture-socket'){
  // The first line of a socket carries its ticket, the others are messages from the page.
  let socket=sockets.get(body.key);
  if(body.ticket){
   const room=rooms.get(body.room),known=new Set(room.sockets()),mark=outbox.length;
   await worker.fetch(new Request('https://rooms.example/api/rooms/ws/'+body.room,{headers:{Origin:env.ALLOWED_ORIGIN,Upgrade:'websocket','Sec-WebSocket-Protocol':'mb-room-v1, '+body.ticket}}),env);
   socket=room.sockets().find(s=>!known.has(s));
   if(socket){socket.key=body.key;socket.room=room;sockets.set(body.key,socket);for(const m of outbox.slice(mark))m.socket??=body.key}
  }else if(socket&&body.closed){socket.readyState=3;socket.room.webSocketClose(socket)}
  else if(socket)await socket.room.webSocketMessage(socket,body.data);
  process.stdout.write(JSON.stringify({sockets:outbox.splice(0)})+'\n');continue;
 }
 if(body.action==='create'||body.teacherToken==='fixture')body.teacherToken=(await signTeacherSession('fixture-account',env.ROOM_CREATE_KEY)).teacherToken;
 if(body.credential?.startsWith?.('fixture:'))body.credential=await googleCredential(body.credential.slice(8));
 // Large bodies arrive compressed on their own address.
 const packed=body['fixture-packed'];delete body['fixture-packed'];
 const photo=body['fixture-photo'];delete body['fixture-photo'];
 const response=await worker.fetch(new Request('https://rooms.example/api/rooms'+(packed?'/board/'+body.room:photo?'/photo/'+photo:''),{
  method:'POST',headers:{Origin:env.ALLOWED_ORIGIN,'Content-Type':packed?'application/octet-stream':'application/json'},body:packed?gzipSync(JSON.stringify(body)):JSON.stringify(body)
 }),env);
 process.stdout.write(JSON.stringify({status:response.status,body:await response.json(),sockets:outbox.splice(0)})+'\n');
}
