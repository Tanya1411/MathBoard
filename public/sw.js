// MathBoard v78 — Cloudflare canonical routes.
const PREFIX='mmco-mathboard:'+self.registration.scope+':';
const CACHE=PREFIX+'v696-save-warnings-and-google-mobile-shared-menu-classroom-icon-mobile-pc-order-delete-before-text-mobile-geometry-tools-demo-render-close-contrast-single-demo-controls-notebook-half-cell-scale-scale-label-fit-verified-practice-construction-context-point-vector-classroom-menu-straight-icon-autosave-warning-only-v2-object-context-menu-lesson-error-review-named-lessons-lesson-codes-compact-room-menu-room-name-diagnostics-faster-room-sync-merge-wait-object-patch-rebase-google-teacher-login-main-merged-v697-v698-shape-cursors-drive-list-v699-rich-text-reflow-circumcircle-v700-mobile-instrument-icons-theorem-text-v701-notebook-row-spacing-v703-context-mobile-compass-v704-proportional-text-v705-mobile-notebook-v706-view-simple-v707-soft-grid-magnet-v708-drive-previews-v709-board-tabs-v710-all-board-drive-close-v711-help-v713-external-core-v715-layout-css-v716-visible-timers-v717-resize-v718-smartwrite-pan-home-no-mini-pencil-case-grid-text-drive-thumbnails-v720-hd-drive-preview-refresh-v721-timed-drive-save-independent-copy-grouped-history-v722-unified-google-login-release-sync-v723-save-status-details-v724-drive-write-check-save-button-right-v725-drive-recovery-v726-auto-close-save-status-v727-drive-version-check-v728-save-queue-v729-reconcile-drive-revisions-v730-first-click-save-v731-single-google-login-v732-terms-v733-privacy-v734-account-data-v735-themed-dialogs-v736-dialog-coverage-safe-focus';
const ASSETS=["./", "./board", "./board-core-v718.js", "./board-layout-v715.css", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./site.css", "./site.js", "./action-dialogs.js", "./assets/board.webp", "./assets/export.webp", "./assets/geometry.webp", "./assets/graphs.webp", "./assets/help.webp", "./assets/import.webp", "./assets/mobile.webp", "./assets/practice.webp", "./assets/presentation.webp", "./assets/writing.webp", "./assets/current.webp", "./assets/mmco-logo.svg", "./site.js?v=736", "./google-config.js", "./google-drive.js", "./google-workspace.js", "./privacy", "./terms", "./rooms.js", "./rooms-config.js"];
const url=p=>new URL(p,self.registration.scope).href;
const allowed=new Set(ASSETS.map(url));
const aliases=new Map([['./index.html','./'],['./board.html','./board'],['./privacy.html','./privacy'],['./terms.html','./terms']].map(([a,b])=>[url(a),url(b)]));
const fresh=new Set(['./','./board','./privacy','./terms','./manifest.webmanifest','./google-config.js','./google-drive.js','./google-workspace.js','./site.js','./site.js?v=736','./action-dialogs.js','./site.css','./rooms.js','./rooms-config.js'].map(url));
// Install atomically for the essential application; a missing optional illustration
// or integration script must not prevent the new worker from installing.
const CORE=['./','./board','./board-core-v718.js','./board-layout-v715.css','./site.css','./site.js','./site.js?v=736','./action-dialogs.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const OPTIONAL=ASSETS.filter(p=>!CORE.includes(p));
// Only complete, public same-origin runtime responses may replace an offline resource.
function cacheable(response){const cc=response.headers.get('Cache-Control')||'';return response.status===200&&!/(?:^|,)\s*(?:private|no-store)(?:\s*(?:=|,|$))/i.test(cc)&&!(response.headers.get('Vary')||'').split(',').some(v=>['*','cookie','authorization'].includes(v.trim().toLowerCase()))&&!response.headers.has('Content-Range')&&(!response.url||new URL(response.url).origin===self.location.origin);}
async function remember(key,response){try{const c=await caches.open(CACHE);if(cacheable(response))await c.put(key,response.clone());else if(response.status===200)await c.delete(key);}catch{/* storage failure must not hide the network response */}}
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
 e.respondWith((async()=>{
   const cached=async()=>{let hit;try{hit=await (await caches.open(CACHE)).match(key)}catch{return null}if(!hit)return null;return hit.redirected&&r.redirect!=='follow'?new Response(hit.body,{status:hit.status,statusText:hit.statusText,headers:hit.headers}):hit;};
   if(r.mode==='navigate'||fresh.has(key)){
     try{const response=await fetch(aliases.has(u.href)?key:r,{cache:"no-cache"});if([502,503,504].includes(response.status)){const hit=await cached();if(hit)return hit;}if(response.ok)await remember(key,response);return response;}catch(err){const hit=await cached();if(hit)return hit;throw err;}
   }
   const hit=await cached();if(hit)return hit;
   // Recover optional assets missed during installation on their first successful request.
   const response=await fetch(r);
   if(response.ok)await remember(key,response);
   return response;
 })());
});
