/* Photos of a shared board. The board itself holds only a short reference to each photo;
   the photo is stored by the room and kept here, so that it is loaded once. */
(function(){
'use strict';
const REF=/^mbimg:[a-f0-9]{64}$/, KEEP=30*86400000, RETRY=5000, LONGEST=300000;
const memory=new Map(), loading=new Map(), failed=new Map();
const isRef=v=>typeof v==='string'&&REF.test(v);
let fetcher=null, limit=0, base=null;
// The browser's own database. Without it (private window) photos are loaded from the room again.
function store(){
 return base||=new Promise((resolve,reject)=>{
  const r=indexedDB.open('mathboard-room-images',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('images',{keyPath:'ref'}).createIndex('at','at');
  r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>db.close();resolve(db);
   try{db.transaction('images','readwrite').objectStore('images').index('at').openCursor(IDBKeyRange.upperBound(Date.now()-KEEP)).onsuccess=e=>{const c=e.target.result;if(c){c.delete();c.continue()}}}catch{}};
  r.onerror=r.onblocked=()=>reject(r.error||Error('blocked'));
 });
}
async function saved(ref){
 try{const db=await store();return await new Promise((ok,no)=>{const r=db.transaction('images').objectStore('images').get(ref);r.onsuccess=()=>ok(r.result?.data);r.onerror=()=>no(r.error)})}catch{return undefined}
}
async function remember(ref,data){
 memory.set(ref,data);
 try{const db=await store();await new Promise((ok,no)=>{const t=db.transaction('images','readwrite');t.objectStore('images').put({ref,data,at:Date.now()});t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error)})}catch{}
}
async function refOf(data){
 const sum=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
 return 'mbimg:'+Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('');
}
// A pasted screenshot can be larger than one photo may be. Reduce it as little as needed.
async function shrink(data){
 if(!limit||data.length<=limit)return data;
 const im=new Image();im.src=data;await im.decode();
 const c=document.createElement('canvas');let k=Math.min(1,2400/Math.max(im.naturalWidth,im.naturalHeight));
 for(let i=0;i<9;i++,k*=.8){
  c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
  c.getContext('2d').drawImage(im,0,0,c.width,c.height);
  const out=c.toDataURL('image/webp',.88);
  if(out.length<=limit){c.width=c.height=1;return out}
 }
 throw Error('Завелике зображення для спільної дошки.');
}
// Returns a reference for a photo that is on this device.
async function keep(data){
 if(isRef(data))return data;
 const small=await shrink(data),ref=await refOf(small);
 if(!memory.has(ref))await remember(ref,small);
 return ref;
}
function load(ref){
 if(memory.has(ref))return Promise.resolve(memory.get(ref));
 if(loading.has(ref))return loading.get(ref);
 if((failed.get(ref)?.until||0)>Date.now())return Promise.reject(Error('Зображення ще не завантажилося.'));
 const work=(async()=>{
  let data=await saved(ref);
  if(data)memory.set(ref,data);
  else{
   if(!fetcher)throw Error('Зображення ще не завантажилося.');
   data=await fetcher(ref);if(typeof data!=='string'||!/^data:image\//.test(data))throw Error('Некоректне зображення.');
   await remember(ref,data);
  }
  failed.delete(ref);return data;
 })().catch(e=>{const n=(failed.get(ref)?.n||0)+1;failed.set(ref,{n,until:Date.now()+Math.min(LONGEST,RETRY*2**(n-1))});throw e}).finally(()=>loading.delete(ref));
 loading.set(ref,work);return work;
}
const refs=raw=>raw.includes('"mbimg:')?[...new Set(Object.values(JSON.parse(raw).imgs||{}).filter(isRef))]:[];
// For files and copies that leave the shared board: put the photos back inside.
function fill(raw){
 if(!raw.includes('"mbimg:'))return raw;
 const d=JSON.parse(raw);
 for(const [id,v] of Object.entries(d.imgs||{}))if(isRef(v)&&memory.has(v))d.imgs[id]=memory.get(v);
 return JSON.stringify(d);
}
async function whole(raw){await Promise.all(refs(raw).map(load));return fill(raw)}
window.mbRoomImages={isRef,keep,load,refs,fill,whole,retryIn:ref=>Math.max(0,(failed.get(ref)?.until||0)-Date.now()),peek:ref=>memory.get(ref),
 get limit(){return limit},connect(fn,max){fetcher=fn;limit=max}};
})();
