// Shared boards above the former 512 KB: compact lines, photos apart from the board, old rooms carried over.
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {MAX_BOARD,MAX_IMAGE,packPoints,unpackPoints} from './board-store.mjs';
const origin='https://mathboard.example',secret='test-secret-only-0123456789',stores=new Map(),rooms=new Map();
const open=(id,map)=>{
 stores.set(id,map);let lock=Promise.resolve();
 const storage={get:async k=>structuredClone(map.get(k)),
  put:async(k,v)=>{const all=typeof k==='string'?{[k]:v}:k;assert(Object.keys(all).length<=128,'one write holds up to 128 keys');for(const [key,x] of Object.entries(all)){assert((x?.data?.length||JSON.stringify(x).length)<8*1024*1024);map.set(key,structuredClone(x))}},
  delete:async keys=>{for(const k of [keys].flat())map.delete(k)},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};
 rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));
};
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:id=>id,get(id){if(!rooms.has(id))open(id,new Map());return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))}}}};
const send=async(url,body,expect,type='application/json')=>{const r=await worker.fetch(new Request('https://rooms.example/api/rooms'+url,{method:'POST',headers:{Origin:origin,'Content-Type':type},body}),env);const d=await r.json();assert.equal(r.status,expect,JSON.stringify(d).slice(0,200));return d};
const call=(body,expect=200)=>send('',JSON.stringify(body),expect);
const packed=(body,expect=200,zip=true)=>send('/board/'+body.room,zip?gzipSync(JSON.stringify(body)):JSON.stringify(body),expect,'application/octet-stream');
const teacherToken=(await signTeacherSession('fixture',secret)).teacherToken;
async function room(){const a=await call({action:'create',teacherToken},201);return {own:{room:a.room,token:a.token},invite:a.invite}}
async function pupil(r,role){const g=await call({action:'join',room:r.own.room,token:r.invite}),me={room:r.own.room,token:g.token};if(role){const id=(await call({action:'status',...r.own})).members.at(-1).id;await call({action:'role-set',...r.own,id,role})}return me}
const picture=(n,size=200)=>'data:image/png;base64,'+(n+'A').padEnd(size,'B');
const board=(pages,imgs={})=>JSON.stringify({pi:0,pages,imgs});

// Points survive the shared form exactly to 1/100 and repeated packing changes nothing.
const pts=[{x:392.12345,y:-165.5},{x:0,y:0},{x:-1.005,y:1e6}],line=packPoints(pts);
assert.deepEqual(unpackPoints(line),[{x:392.12,y:-165.5},{x:0,y:0},{x:-1,y:1e6}]);
assert.equal(packPoints(unpackPoints(line)),line);
assert.equal(packPoints([{x:1,y:2,p:.5}]).length,1);assert.throws(()=>unpackPoints('1 2 3'));

// A page of the new site: photo first, then a board that names it.
{
 const r=await room(),viewer=await pupil(r),data=picture('one');
 const {ref}=await packed({action:'image-put',...r.own,data});
 assert.match(ref,/^mbimg:[a-f0-9]{64}$/);
 const raw=board([[{_id:1,type:'img',iid:'i1'},{_id:2,type:'pen',pts:line}]],{i1:ref});
 const lost='mbimg:'+'0'.repeat(64);
 assert.deepEqual((await packed({action:'board-write',...r.own,base:0,raw:raw.replace(ref,lost),packed:true},424)).missing,[lost]);
 assert.equal((await packed({action:'board-write',...r.own,base:0,raw,packed:true})).revision,1);
 const read=await call({action:'board-read',...viewer,packed:true});
 assert.equal(read.raw,raw);assert.deepEqual(read.store,{board:MAX_BOARD,image:MAX_IMAGE});
 assert.equal((await call({action:'image-read',...viewer,ref})).data,data);
 // A page opened before the update still receives the whole board.
 const old=JSON.parse((await call({action:'board-read',...viewer})).raw);
 assert.equal(old.imgs.i1,data);assert.deepEqual(old.pages[0][1].pts,unpackPoints(line));
 // Its unchanged copy is recognised as the same revision.
 assert.equal((await call({action:'board-write',...r.own,base:1,raw:JSON.stringify(old)})).revision,1);
 // Access is the board's: another room, no token, a pupil who only watches.
 const other=await room();
 await call({action:'image-read',...other.own,ref},404);await call({action:'image-read',room:r.own.room,token:other.own.token,ref},403);
 await packed({action:'image-put',...viewer,data:picture('two')},423);
 await packed({action:'image-put',...r.own,data:'data:text/html;base64,AAAA'},400);
 await packed({action:'image-put',...r.own,data:picture('x',MAX_IMAGE+1)},413);
 await packed({action:'status',...r.own},400);
 await packed({action:'board-write',...r.own,base:1,raw:'x'.repeat(MAX_BOARD+1)},413);
 await packed({action:'board-write',...r.own,base:1,raw:'x'.repeat(MAX_BOARD*4)},400);
 assert.equal((await packed({action:'board-write',...r.own,base:1,raw:board([[]]),packed:true},200,false)).revision,2);
 // A restored version still has its photo.
 assert.equal((await call({action:'history-restore',...r.own,base:2,revision:1,packed:true})).raw,raw);
 await call({action:'close',...r.own});assert.equal(stores.get(r.own.room).size,0,'photos go with the room');
}
// More than four times the former limit, through eleven versions, all of them restorable.
{
 const r=await room(),stroke=i=>({_id:i,type:'pen',color:'#1d2433',size:3,pts:packPoints(Array.from({length:40},(_,k)=>({x:100+k*3.37+Math.sin(k+i)*9,y:i%700+Math.cos(k*i)*9})))});
 const many=Array.from({length:4500},(_,i)=>stroke(i+1));let raw=board([many]);
 const full=JSON.stringify({pi:0,pages:[many.map(o=>({...o,pts:unpackPoints(o.pts)}))]}).length;
 assert(raw.length<MAX_BOARD&&full>8*512*1024,'compact '+raw.length+' of '+full);
 for(let i=0;i<13;i++){many[0].size=i+1;await packed({action:'board-write',...r.own,base:i,raw:raw=board([many]),packed:true})}
 assert.equal((await call({action:'board-read',...r.own,packed:true})).raw,raw);
 const list=(await call({action:'history-list',...r.own})).entries;
 assert(list.length>=6&&list.length<=11);
 assert.equal(JSON.parse((await call({action:'history-restore',...r.own,base:13,revision:list.at(-1).revision,packed:true})).raw).pages[0][0].size,list.at(-1).revision);
}
// A full store first drops photos that no kept version shows.
{
 const r=await room(),keep=(await packed({action:'image-put',...r.own,data:picture('keep')})).ref;
 await packed({action:'board-write',...r.own,base:0,raw:board([[{_id:1,type:'img',iid:'i1'}]],{i1:keep}),packed:true});
 const map=stores.get(r.own.room),index=map.get('images');
 for(let i=0;i<400;i++){const h=i.toString(16).padStart(64,'0');index[h]={n:10,at:Date.now()};map.set('image:'+h,'x')}
 map.set('images',index);
 await packed({action:'image-put',...r.own,data:picture('new')},413);
 for(const h of Object.keys(index))index[h].at=0;map.set('images',index);
 const added=(await packed({action:'image-put',...r.own,data:picture('new')})).ref;
 assert.deepEqual(Object.keys(map.get('images')).map(h=>'mbimg:'+h).sort(),[keep,added].sort());
 assert.equal([...map.keys()].filter(k=>k.startsWith('image:')).length,2);
 // Photos inside a board obey the same limit.
 const imgs=Object.fromEntries(Array.from({length:401},(_,i)=>['i'+(i+1),picture('n'+i,40)]));
 await call({action:'board-write',...r.own,base:1,raw:board([[]],imgs)},413);
 const some=Object.fromEntries(Object.entries(imgs).slice(0,200));
 await call({action:'board-write',...r.own,base:1,raw:board([Object.keys(some).map((iid,i)=>({_id:i+1,type:'img',iid}))],some)});
 assert.equal([...map.keys()].filter(k=>k.startsWith('image:')).length,202);
}
// A lasting board saved by the previous version: same revision, history, locks and photo.
{
 const r=await room(),editor=await pupil(r,'editor'),map=stores.get(r.own.room),data=picture('old');
 const at=x=>board([[{_id:1,type:'img',iid:'i1'},{_id:2,type:'pen',pts:[{x:x+.123456,y:2},{x:9,y:9}]},{_id:3,type:'line',x}]],{i1:data});
 map.set('board',{revision:7,raw:at(7),at:70,by:'Власник',kind:'edit',mergeFloor:5,history:[{revision:5,raw:at(5),at:50,by:'Власник',kind:'restore'},{revision:6,raw:at(6),at:60,by:'Учасник 1',kind:'edit'}]});
 map.set('room',{...map.get('room'),locks:[1,2]});
 const read=await call({action:'board-read',...editor,packed:true}),d=JSON.parse(read.raw);
 assert.equal(read.revision,7);assert.equal(typeof d.pages[0][1].pts,'string');assert.match(d.imgs.i1,/^mbimg:/);
 assert.equal(map.get('board').raw,undefined);assert.equal([...map.keys()].filter(k=>k.startsWith('image:')).length,1);
 // An old page that still holds the unrounded copy may edit beside the locked objects.
 const edit=JSON.parse(at(7));edit.pages[0][2].x=70;
 assert.equal((await call({action:'board-write',...editor,base:7,raw:JSON.stringify(edit)})).revision,8);
 edit.pages[0][1].pts[0].x=50;await call({action:'board-write',...editor,base:8,raw:JSON.stringify(edit)},423);
 assert.deepEqual((await call({action:'history-list',...r.own})).entries.map(e=>[e.revision,e.by]),[[8,'Учасник 1'],[7,'Власник'],[6,'Учасник 1'],[5,'Власник']]);
 // Merging against a version saved before the move.
 const late=JSON.parse(at(6));late.pages[0].push({_id:4,type:'point'});late.pages[0][2].x=70;
 const merged=await call({action:'board-write',...r.own,base:6,raw:JSON.stringify(late),merge:true,packed:true});
 assert.equal(merged.merged,true);assert.deepEqual(JSON.parse(merged.raw).pages[0].map(o=>o._id),[1,2,3,4]);
 assert.equal(JSON.parse((await call({action:'history-restore',...r.own,base:9,revision:5,packed:true})).raw).pages[0][2].x,5);
}
console.log('PASS: compact lines, photos beside the board and as closed as it, 2 MB boards, bounded versions, cleanup, boards of the previous format');
