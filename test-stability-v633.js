const assert=require('node:assert/strict');const fs=require('node:fs'),vm=require('node:vm');let n=0;const eq=(a,b)=>{assert.deepEqual(a,b);n++};
(async()=>{
 const {default:worker,Room}=await import('./room-worker/worker.mjs');
 const data=new Map();let writes=[],fail=false,lock=Promise.resolve();
 const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{const entries=typeof k==='string'?[[k,v]]:Object.entries(k);writes.push(entries.map(([k])=>k));if(fail&&entries.length>1)throw Error('mock atomic write failure');for(const [key,value] of entries)data.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>data.clear()};
 const room=new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}});
 const origin='https://mathboard.example',key='test-only-key-not-production';const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:key,ROOMS:{idFromName:x=>x,get:()=>({fetch:(url,opts)=>room.fetch(new Request(url,opts))})}};
 async function call(d,status=200){const r=await worker.fetch(new Request('https://room.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(d)}),env);eq(r.status,status);return r.json()}
 const raw=x=>JSON.stringify({pi:0,pages:[[{_id:1,type:'point',x}]],imgs:{}});
 const created=await call({action:'create-task',key,kind:'group',raw:raw(1)},201),auth={room:created.room,token:created.token};eq(writes.at(-1).sort(),['board','room']);eq(data.get('board').revision,1);
 await call({action:'board-write',...auth,base:2,raw:raw(2),merge:true},400);
 await call({action:'board-write',...auth,base:1,raw:raw(2)});eq(writes.at(-1).sort(),['board','room']);eq(data.get('board').revision,2);
 await call({action:'board-write',...auth,base:1,raw:raw(3),merge:'true'},409);
 const before=structuredClone(data.get('board'));fail=true;await call({action:'history-restore',...auth,base:2,revision:1},400);eq(data.get('board'),before);fail=false;
 await call({action:'history-restore',...auth,base:2,revision:1});eq(writes.at(-1).sort(),['board','room']);eq(data.get('board').raw,raw(1));eq(data.get('board').revision,3);
 const source=fs.readFileSync('rooms.js','utf8');const snippet=source.slice(source.indexOf('async function tick(){'),source.indexOf("window.addEventListener('offline'"));
 const empty=JSON.stringify({pi:0,pages:[[]],title:'empty'}),modified=JSON.stringify({pi:0,pages:[[]],title:'new title'});let local=empty,accepted=0,conflicts=0,mode='change';const ctx={session:{role:'owner',room:'room'},syncBusy:false,stopped:false,baseline:null,revision:0,conflicted:false,lastSent:null,canEdit:true,roomMode:'edit',presenterPage:0,followPresenter:true,pushPending:false,delay:2500,navigator:{onLine:true},document:{visibilityState:'visible'},bridge:()=>({idle:()=>true,read:()=>local}),inWorkspace:()=>true,auth:()=>({}),canonical:s=>s,checked:s=>s,updatePolicy(){},paintSync(){},renderLocks(){},scheduleSync(){},sessionStorage:{setItem(){},getItem(){return null}},conflict(){conflicts++;ctx.conflicted=true},accept(s,rev){accepted++;local=s;ctx.baseline=s;ctx.revision=rev;return true},call:async(action)=>{if(action==='board-read'){if(mode==='change')local=modified;return {raw:raw(1),revision:1}}if(action==='board-write')return {revision:'2'};throw Error('unexpected call')}};vm.createContext(ctx);vm.runInContext(snippet,ctx);
 await ctx.tick();eq(conflicts,1);eq(accepted,0);eq(local,modified);
 mode='normal';local=empty;ctx.conflicted=false;await ctx.tick();eq(accepted,1);eq(ctx.baseline,raw(1));
 local=raw(2);await ctx.tick();eq(ctx.baseline,raw(1));eq(ctx.revision,1);eq(local,raw(2));
 console.log(n+' assertions passed (mock storage and client VM)');
})().catch(e=>{console.error(e);process.exitCode=1});
