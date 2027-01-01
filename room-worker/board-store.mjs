// How a shared board is kept: a small record, its versions as separate compressed values, and photos apart from both.
// Everything stays in the room's own storage object, so a photo is exactly as closed as its board and goes with it.
import {closedPages,hasTeacherOnly} from './pages.mjs';
export const MAX_BOARD=2*1024*1024, MAX_IMAGE=1500000, MAX_IMAGES=40*1024*1024, MAX_IMAGE_COUNT=400;
const HISTORY_COUNT=10, HISTORY_BYTES=6*1024*1024, SLOTS=HISTORY_COUNT+1, YOUNG=10*60*1000;
const INK=new Set(['pen','marker','eraser']), IMAGE=/^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|svg\+xml|avif|x-icon);/i;
export const imageRef=v=>typeof v==='string'&&/^mbimg:[a-f0-9]{64}$/.test(v);
const full=index=>{const all=Object.values(index);return all.length>MAX_IMAGE_COUNT||all.reduce((n,x)=>n+x.n,0)>MAX_IMAGES};
const encoder=new TextEncoder(), size=v=>encoder.encode(v).length;
const slot=revision=>'raw:'+revision%SLOTS;
const hex=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(v))),x=>x.toString(16).padStart(2,'0')).join('');

/* ---------- The shared form of a board. public/board-core-v718.js holds the same two functions. ---------- */
// Points of a line become steps of 1/100 board unit: about six times shorter than {"x":…,"y":…}.
export function packPoints(pts){
 let x=0,y=0,out='';
 for(const p of pts){
  if(!p||typeof p!=='object'||Object.keys(p).length!==2||!Number.isFinite(p.x)||!Number.isFinite(p.y)||Math.abs(p.x)>1e9||Math.abs(p.y)>1e9)return pts;
  const nx=Math.round(p.x*100),ny=Math.round(p.y*100);
  out+=(out?' ':'')+(nx-x)+' '+(ny-y);x=nx;y=ny;
 }
 return out||pts;
}
export function unpackPoints(text){
 if(!/^-?\d+ -?\d+(?: -?\d+ -?\d+)*$/.test(text))throw Error('Invalid points');
 const n=text.split(' '),pts=[];let x=0,y=0;
 for(let i=0;i<n.length;i+=2){x+=Number(n[i]);y+=Number(n[i+1]);pts.push({x:x/100,y:y/100})}
 return pts;
}
const inkOf=d=>Array.isArray(d?.pages)?d.pages.flat().filter(o=>o&&INK.has(o.type)&&!o.face):[];

export async function squeeze(raw){return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())}
// Stops as soon as the content is larger than allowed, so a tiny archive cannot fill the memory.
export async function expand(bytes,limit){
 if(bytes[0]!==0x1f||bytes[1]!==0x8b){if(bytes.length>limit)throw Error('Body too large');return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let out='',n=0;
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit){await reader.cancel();throw Error('Body too large')}out+=decoder.decode(value,{stream:true})}
 return out+decoder.decode();
}

export class BoardStore{
 // `kept` names the photos that recorded lessons still show.
 // `held` names those of lessons put away: they stay whatever happens.
 constructor(storage,kept=async()=>new Set(),held=async()=>new Set()){this.storage=storage;this.kept=kept;this.held=held;this.cache=null}
 // The record: revision, author, page count and the list of earlier versions. Never the content.
 async read(){
  const b=await this.storage.get('board');
  return b&&typeof b.raw==='string'?this.migrate(b):b||{revision:0,history:[]};
 }
 async content(board,revision=board.revision){
  if(!revision)return null;
  if(this.cache?.revision===revision)return this.cache.raw;
  const kept=await this.storage.get(slot(revision));if(kept?.revision!==revision)throw Error('Version missing');
  const raw=await expand(kept.data,Infinity);
  if(revision===board.revision)this.cache={revision,raw};
  return raw;
 }
 // Boards saved before photos were separated keep their revision and history.
 async migrate(old){
  const puts={},history=[];
  for(const v of [...(old.history||[]),old]){
   const shared=await this.shared(v.raw,puts),entry=await this.version(v.revision,shared,puts);
   history.push({...entry,at:v.at||null,by:v.by||'Попередня версія',kind:v.kind||'edit'});
  }
  const last=history.pop(),board={...last,mergeFloor:old.mergeFloor||0,history:history.slice(-HISTORY_COUNT)};
  // Content first and the record last: an interrupted move leaves the old record in charge.
  for(const [key,value] of Object.entries(puts))await this.storage.put(key,value);
  await this.storage.put('board',board);
  return board;
 }
 async version(revision,raw,puts){
  const data=await squeeze(raw);puts[slot(revision)]={revision,data};
  const d=JSON.parse(raw),closed=closedPages(d);
  return {revision,bytes:data.length,pages:d.pages.length,...(closed.length?{closed}:{}),...(hasTeacherOnly(d)?{hides:true}:{})};
 }
 // Adds a version. The caller writes `puts` together with the room, so both change or neither does.
 async next(board,raw,member,now,kind){
  const puts={},entry=await this.version(board.revision+1,raw,puts),history=[...(board.history||[])];
  if(board.revision){const {revision,bytes,pages,at,by,kind}=board;history.push({revision,bytes,pages,at,by,kind})}
  let bytes=history.reduce((n,x)=>n+x.bytes,0);
  while(history.length>HISTORY_COUNT||bytes>HISTORY_BYTES)bytes-=history.shift().bytes;
  puts.board={...entry,at:now,by:member.label,kind,history,mergeFloor:kind==='restore'?entry.revision:(board.mergeFloor||0)};
  this.cache=null;
  return {board:puts.board,puts,done:()=>{this.cache={revision:entry.revision,raw}}};
 }
 // Brings a board from any page, old or new, to the shared form. New photos are added to `puts`.
 async shared(raw,puts){
  if(!raw.includes('"pts":[')&&!raw.includes('"data:image/'))return raw;
  const d=JSON.parse(raw);let changed=false;
  for(const o of inkOf(d))if(Array.isArray(o.pts)){const p=packPoints(o.pts);if(p!==o.pts){o.pts=p;changed=true}}
  for(const [id,v] of Object.entries(d.imgs||{}))if(typeof v==='string'&&IMAGE.test(v)){d.imgs[id]=(await this.addImage(v,puts)).ref;changed=true}
  return changed?JSON.stringify(d):raw;
 }
 async images(puts={}){return puts.images||await this.storage.get('images')||{}}
 async addImage(data,puts,now=Date.now()){
  const hash=await hex(data),index=await this.images(puts),ref='mbimg:'+hash;
  if(!index[hash]){puts.images={...index,[hash]:{n:data.length,at:now}};puts['image:'+hash]=data}
  return {ref};
 }
 // References to photos the room does not have. The page uploads them and repeats the save.
 async missing(raw,puts){
  if(!raw.includes('"mbimg:'))return [];
  const index=await this.images(puts);
  return [...new Set(Object.values(JSON.parse(raw).imgs||{}).filter(v=>imageRef(v)&&!index[v.slice(6)]))];
 }
 async putImage(data,now){
  if(typeof data!=='string'||!IMAGE.test(data))return {status:400};
  if(data.length>MAX_IMAGE)return {status:413};
  const puts={},{ref}=await this.addImage(data,puts,now);
  if(puts.images){
   if(full(puts.images)){
    // Photos of past lessons go only when nothing else can make room.
    const idle=await this.unused(puts.images,ref.slice(6),now),kept=await this.kept(),unused=[];
    for(const past of [false,true])if(full(puts.images))for(const hash of idle)if(kept.has(hash.slice(0,16))===past){delete puts.images[hash];unused.push(hash)}
    if(full(puts.images))return {status:413};
    // The list goes first: a photo without a row is only lost space, a row without a photo is a broken board.
    await this.storage.put(puts);
    for(let i=0;i<unused.length;i+=100)await this.storage.delete(unused.slice(i,i+100).map(h=>'image:'+h));
   }else await this.storage.put(puts);
  }
  return {status:200,ref};
 }
 // Photos no kept version shows. A fresh one may belong to a save that is still on its way.
 async unused(index,added,now){
  const board=await this.read(),used=new Set([added,...await this.held()]);
  for(const v of [...(board.history||[]),board])if(v.revision)for(const ref of Object.values(JSON.parse(await this.content(board,v.revision)).imgs||{}))if(imageRef(ref))used.add(ref.slice(6));
  return Object.keys(index).filter(h=>!used.has(h)&&now-index[h].at>YOUNG);
 }
 // Photos that came inside a board obey the same limit as uploaded ones.
 overfull(puts){return !!puts.images&&full(puts.images)}
 // One write holds up to 128 keys, so many small photos are stored before the version that shows them.
 async spill(puts){
  const keys=Object.keys(puts).filter(k=>k.startsWith('image:'));if(keys.length<100)return;
  for(const key of keys){await this.storage.put(key,puts[key]);delete puts[key]}
 }
 async image(ref){return imageRef(ref)&&(await this.images())[ref.slice(6)]?await this.storage.get('image:'+ref.slice(6)):undefined}
 // A page opened before this version of the site, and the task previews, expect everything inside the board.
 async whole(raw){
  const d=JSON.parse(raw);
  for(const o of inkOf(d))if(typeof o.pts==='string')o.pts=unpackPoints(o.pts);
  for(const [id,v] of Object.entries(d.imgs||{}))if(imageRef(v)){const data=await this.image(v);if(data)d.imgs[id]=data}
  return JSON.stringify(d);
 }
}
export const tooLarge=raw=>size(raw)>MAX_BOARD;
