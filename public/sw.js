// MathBoard v78 — Cloudflare canonical routes.
const PREFIX='mmco-mathboard:'+self.registration.scope+':';
const CACHE=PREFIX+'v740-shell-collaboration-128';
const ASSETS=["./", "./board", "./board-core-v718.js", "./room-images.js", "./figure-sketch.js", "./ref-cards.js", "./textbook.js", "./own-exercise.js", "./find-error.js", "./order-steps.js", "./step-check.js", "./flash-cards.js", "./solid-combos.js", "./board-video.js", "./board-layout-v715.css", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./site.css", "./site.js", "./action-dialogs.js", "./assets/home-board.webp", "./assets/mmco-logo.svg", "./site.js?v=740", "./google-config.js", "./google-drive.js", "./google-workspace.js", "./privacy", "./terms", "./rooms.js", "./progress-map.js", "./students.js", "./lesson-recorder.js", "./topic-tasks.js", "./nmt-score.js", "./nmt-variant.js", "./task-check.js", "./fraction-field.js", "./task-panel.js", "./board-pages.js", "./lesson-archive.js", "./lesson-time.js", "./board-check.js", "./next-lesson.js", "./limits.js", "./notebook-photos.js", "./homework.js", "./rooms-config.js", "./livekit-video.js", "./realtime-peer.js", "./direct-peer.js"];
const url=p=>new URL(p,self.registration.scope).href;
const allowed=new Set(ASSETS.map(url));
// PDF.js is loaded only when a document is opened. Cache the engine, never a user's file.
for(const asset of ['pdf.js','pdf.worker.js'])allowed.add(url('./vendor/pdfjs-4.10.38/'+asset));
allowed.add(url('./pdf-ocr-v1.js'));
// Extra document engines are cached only after the corresponding format is opened.
for(const asset of ['lesson-reader-v1.js','lesson-extended-v1.js'])allowed.add(url('./'+asset));
for(const asset of ["heic.js","office.js","legacy.js","sheet.js","psd.js","tiff.js","djvu_rs.js","djvu_rs_bg.wasm"])allowed.add(url("./vendor/lesson-files-v1/"+asset));
for(const asset of ['gtcrn.js','gtcrn.wasm','rnnoise.js','rnnoise.wasm'])allowed.add(url('./vendor/noise-0.4.2/'+asset));
allowed.add(url('./voice-gate.js'));
for(const asset of ['camera-view.js','camera-worker.js','assets/camera/selfie-segmenter.tflite','assets/camera/face-landmarker.task','vendor/segmenter-0.10.14/vision.js','vendor/segmenter-0.10.14/engine.js','vendor/segmenter-0.10.14/engine.wasm'])allowed.add(url('./'+asset));
for(const asset of ['core.js','ukr.traineddata','eng.traineddata'])allowed.add(url('./vendor/ocr-6.0.0/'+asset));
const aliases=new Map([['./index.html','./'],['./board.html','./board'],['./privacy.html','./privacy'],['./terms.html','./terms']].map(([a,b])=>[url(a),url(b)]));
// The HTML shell and its unversioned core/layout URLs must be revalidated together.
// Otherwise an active older worker can serve obsolete code to a newly deployed shell.
const fresh=new Set(['./','./board','./board-core-v718.js','./room-images.js','./figure-sketch.js','./ref-cards.js','./textbook.js','./own-exercise.js','./find-error.js','./order-steps.js','./step-check.js','./flash-cards.js','./solid-combos.js','./board-video.js','./board-layout-v715.css','./privacy','./terms','./manifest.webmanifest','./google-config.js','./google-drive.js','./google-workspace.js','./site.js','./site.js?v=740','./action-dialogs.js','./site.css','./rooms.js','./progress-map.js','./students.js','./lesson-recorder.js','./topic-tasks.js','./nmt-score.js','./nmt-variant.js','./task-check.js','./fraction-field.js','./task-panel.js','./board-pages.js','./lesson-archive.js','./lesson-time.js','./board-check.js','./next-lesson.js','./limits.js','./notebook-photos.js','./homework.js','./rooms-config.js','./livekit-video.js','./realtime-peer.js','./direct-peer.js','./camera-view.js','./camera-worker.js'].map(url));
// Install atomically for the essential application; a missing optional illustration
// or integration script must not prevent the new worker from installing.
const CORE=['./','./board','./board-core-v718.js','./room-images.js','./figure-sketch.js','./ref-cards.js','./textbook.js','./task-check.js','./own-exercise.js','./find-error.js','./order-steps.js','./step-check.js','./flash-cards.js','./solid-combos.js','./board-video.js','./board-layout-v715.css','./site.css','./site.js','./site.js?v=740','./action-dialogs.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const OPTIONAL=ASSETS.filter(p=>!CORE.includes(p));
// Only complete, public same-origin runtime responses may replace an offline resource.
function cacheable(response){const cc=response.headers.get('Cache-Control')||'';return response.status===200&&!/(?:^|,)\s*(?:private|no-store)(?:\s*(?:=|,|$))/i.test(cc)&&!(response.headers.get('Vary')||'').split(',').some(v=>['*','cookie','authorization'].includes(v.trim().toLowerCase()))&&!response.headers.has('Content-Range')&&(!response.url||new URL(response.url).origin===self.location.origin);}
async function remember(key,response){try{const copy=cacheable(response)?response.clone():null;const c=await caches.open(CACHE);if(copy)await c.put(key,copy);else if(response.status===200)await c.delete(key);}catch{/* storage failure must not hide the network response */}}
// v653: validate precache responses before writing; all essential downloads must succeed.
async function precacheResponse(path){
 const response=await fetch(url(path),{cache:'reload',credentials:'omit',redirect:'follow'});
 if(!cacheable(response))throw Error('Offline resource unavailable: '+path);
 return response;
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(CACHE);
 const responses=await Promise.all(CORE.map(precacheResponse));
 await Promise.all(CORE.map((p,i)=>c.put(url(p),responses[i])));
 await Promise.allSettled(OPTIONAL.map(async p=>c.put(url(p),await precacheResponse(p))));
})()));
self.addEventListener('message',e=>{if(e.data?.type==='MB_ACTIVATE_UPDATE')e.waitUntil(self.skipWaiting())});
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 // Cleanup is best effort: a storage failure must not prevent the new worker taking control.
 try{const keys=await caches.keys();await Promise.allSettled(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>Promise.resolve().then(()=>caches.delete(k))));}catch{/* keep existing caches if listing fails */}
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||r.cache==='no-store'||r.headers?.has('Range')||r.headers?.has('Authorization'))return;
 const key=aliases.get(u.href)||u.href;if(!allowed.has(key))return;
 // Deliver the network response without waiting for the offline cache to finish writing.
 let cacheUpdate=Promise.resolve();
 const responsePromise=(async()=>{
   const cached=async()=>{let hit;try{hit=await (await caches.open(CACHE)).match(key)}catch{return null}if(!hit)return null;return hit.redirected&&r.redirect!=='follow'?new Response(hit.body,{status:hit.status,statusText:hit.statusText,headers:hit.headers}):hit;};
   if(r.mode==='navigate'||fresh.has(key)){
     try{const response=await fetch(aliases.has(u.href)?key:r,{cache:"no-cache"});if([502,503,504].includes(response.status)){const hit=await cached();if(hit)return hit;}if(response.ok)cacheUpdate=remember(key,response);return response;}catch(err){const hit=await cached();if(hit)return hit;throw err;}
   }
   const hit=await cached();if(hit)return hit;
   // Recover optional assets missed during installation on their first successful request.
   const response=await fetch(r);
   if(response.ok)cacheUpdate=remember(key,response);
   return response;
 })();
 e.respondWith(responsePromise);
 // Keep this worker alive until the cloned response has been stored, even if the client has already consumed the original.
 e.waitUntil(responsePromise.then(()=>cacheUpdate,()=>{}));
});
