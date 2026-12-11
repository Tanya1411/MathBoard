// MathBoard v78 — Cloudflare canonical routes.
const PREFIX='mmco-mathboard:'+self.registration.scope+':';
const CACHE=PREFIX+'v402-site2';
const ASSETS=["./", "./board", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./site.css", "./site.js", "./assets/board.webp", "./assets/export.webp", "./assets/geometry.webp", "./assets/graphs.webp", "./assets/help.webp", "./assets/import.webp", "./assets/mobile.webp", "./assets/practice.webp", "./assets/presentation.webp", "./assets/writing.webp", "./assets/current.webp", "./assets/mmco-logo.svg", "./site.js?v=402", "./google-config.js", "./google-drive.js", "./privacy", "./rooms.js", "./rooms-config.js"];
const url=p=>new URL(p,self.registration.scope).href;
const allowed=new Set(ASSETS.map(url));
const aliases=new Map([['./index.html','./'],['./board.html','./board'],['./privacy.html','./privacy']].map(([a,b])=>[url(a),url(b)]));
const fresh=new Set(['./','./board','./privacy','./manifest.webmanifest','./google-config.js','./google-drive.js','./site.js','./site.js?v=402','./site.css','./rooms.js','./rooms-config.js'].map(url));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('message',e=>{if(e.data?.type==='MB_ACTIVATE_UPDATE')e.waitUntil(self.skipWaiting())});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin)return;
 const key=aliases.get(u.href)||u.href;if(!allowed.has(key))return;
 e.respondWith((async()=>{
   const cached=async()=>{const hit=await (await caches.open(CACHE)).match(key);if(!hit)return null;return hit.redirected&&r.redirect!=='follow'?new Response(hit.body,{status:hit.status,statusText:hit.statusText,headers:hit.headers}):hit;};
   if(r.mode==='navigate'||fresh.has(key)){
     try{const response=await fetch(aliases.has(u.href)?key:r,{cache:"no-cache"});if([502,503,504].includes(response.status)){const hit=await cached();if(hit)return hit;}if(response.ok){try{await (await caches.open(CACHE)).put(key,response.clone());}catch(cacheError){/* network response remains usable */}}return response;}catch(err){const hit=await cached();if(hit)return hit;throw err;}
   }
   return await cached()||fetch(r);
 })());
});
