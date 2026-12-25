// Run the actual Worker behind Playwright routes with disposable, in-memory rooms.
// No listening socket, credentials from the environment, external API or media calls.
import {createInterface} from 'node:readline';
import worker,{Room,signTeacherSession} from '../room-worker/worker.mjs';
const origin='https://mathboard.example', rooms=new Map();
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:'test-only-in-memory-0123456789',GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',ROOMS:{
 idFromName:id=>id,
 get(id){
  if(!rooms.has(id)){
   const map=new Map();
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
   let lock=Promise.resolve();
   rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){
    const next=lock.then(fn);lock=next.catch(()=>{});return next;
   }},env));
  }
  return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))};
 }
}};
// Google answers with the public half of a disposable key; everything else stays offline.
const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',keys.publicKey),kid:'fixture'},b64=d=>Buffer.from(JSON.stringify(d)).toString('base64url');
globalThis.fetch=async url=>{if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});throw Error('External requests disabled')};
async function googleCredential(who){
 const iat=Math.floor(Date.now()/1000),body=b64({alg:'RS256',kid:'fixture'})+'.'+b64({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub:who,name:who,email:'fixture@example.com',email_verified:true,iat,exp:iat+3600});
 return body+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(body))).toString('base64url');
}
// Tests of lasting boards move the server's clock instead of waiting for a week.
const now=Date.now;let shift=0;Date.now=()=>now()+shift;
for await(const line of createInterface({input:process.stdin})){
 const body=JSON.parse(line);
 if(body.action==='fixture-clock'){shift=body.ms;process.stdout.write('{"status":200,"body":{}}\n');continue}
 if(body.action==='create'||body.teacherToken==='fixture')body.teacherToken=(await signTeacherSession('fixture-account',env.ROOM_CREATE_KEY)).teacherToken;
 if(body.credential?.startsWith?.('fixture:'))body.credential=await googleCredential(body.credential.slice(8));
 const response=await worker.fetch(new Request('https://rooms.example/api/rooms',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)
 }),env);
 process.stdout.write(JSON.stringify({status:response.status,body:await response.json()})+'\n');
}
