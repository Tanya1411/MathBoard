// Only the isolated Cloudflare preview has a PREVIEW_ROOMS binding.
// The deployed board and every other origin use static assets as before.
import rooms,{Room} from './worker.mjs';

export const previewOrigin='https://test-livekit-cloud-build-mathboard.tanyushka-solod.workers.dev';
const unavailable=()=>Response.json({error:'Preview unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
const denied=()=>new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});

// Do not forward arbitrary environment entries or access the live room namespace.
// This deployment tests the server and its storage with calling disabled.
function isolated(env){
 return {ALLOWED_ORIGIN:previewOrigin,ROOMS:env.PREVIEW_ROOMS,LIVEKIT_ENABLED:'false'};
}

export class PreviewRoom extends Room {
 constructor(ctx,env){super(ctx,isolated(env))}
 async fetch(request){
  if(request.url==='https://room.internal/ready'&&request.method==='GET'){
   // A reserved object, never a lesson. No writes and no board contents.
   await this.storage.get('health');
   return new Response(null,{status:204});
  }
  return super.fetch(request);
 }
}

export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.origin!==previewOrigin||env.MB_VIDEO_PREVIEW!=='test/livekit-cloud-build'){
   return env.ASSETS.fetch(request);
  }
  if(url.pathname!=='/api/rooms')return env.ASSETS.fetch(request);
  if(request.headers.get('Origin')!==previewOrigin||request.method!=='POST'||url.search)return denied();
  if(!env.PREVIEW_ROOMS)return unavailable();
  // During setup only allow the credential-free readiness action. Never pass
  // browser account tokens, board data or user-selected IDs to the server.
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')||
     !/^\d{1,3}$/.test(request.headers.get('Content-Length')||'')||
     Number(request.headers.get('Content-Length'))>128)return denied();
  const data=await request.json().catch(()=>null);
  if(data?.action!=='video-availability'||Object.keys(data).length!==1)return denied();
  try{
   const ns=env.PREVIEW_ROOMS;
   const status=await ns.get(ns.idFromName('video-readiness')).fetch('https://room.internal/ready');
   if(status.status!==204)return unavailable();
   const response=await rooms.fetch(new Request(url,{method:'POST',
    headers:{'Content-Type':'application/json','Origin':previewOrigin},body:JSON.stringify(data)}),isolated(env));
   if(!response.ok)return unavailable();
   const {configured}=await response.json();
   if(typeof configured!=='boolean')return unavailable();
   return Response.json({configured,previewReady:true},{headers:{'Cache-Control':'no-store'}});
  }catch{return unavailable()}
 }
};
