import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
const a=source.indexOf('let pollingStatus=false;'),b=source.indexOf("window.addEventListener('pagehide',()=>{stopStatusTimer()",a);
assert.ok(a>=0&&b>a);
assert.ok(source.includes("dialog.addEventListener('close',()=>{if(dialog.open)return;stopStatusTimer();"));
assert.ok(source.includes('autoRoomInvite();startStatusTimer();if(session)status();}'));
const active=new Map();let next=0,ticks=0,visibility,delay=10000;
const c=vm.createContext({dialog:null,timer:null,session:null,busy:false,
 document:{visibilityState:'visible',addEventListener(type,fn){assert.equal(type,'visibilitychange');visibility=fn;}},
 setInterval(fn,ms){assert.equal(ms,delay);active.set(++next,fn);return next;},
 clearInterval(id){active.delete(id);},status:async()=>{ticks++;}});
vm.runInContext(source.slice(a,b),c);
c.startStatusTimer();assert.equal(active.size,0);
c.dialog={open:true,hasAttribute:key=>key==='data-quick-access'&&!!c.dialog.quick};c.startStatusTimer();c.startStatusTimer();assert.equal(active.size,1);
const tick=()=>[...active.values()][0]();
await tick();assert.equal(ticks,0);
c.session={};await tick();assert.equal(ticks,1);
c.busy=true;await tick();assert.equal(ticks,1);c.busy=false;
c.document.visibilityState='hidden';visibility();assert.equal(active.size,0);
c.startStatusTimer();assert.equal(active.size,0);
c.document.visibilityState='visible';visibility();assert.equal(active.size,1);
await tick();assert.equal(ticks,2);
c.dialog.open=false;c.stopStatusTimer();assert.equal(active.size,0);
visibility();assert.equal(active.size,0);
c.dialog.open=true;c.startStatusTimer();assert.equal(active.size,1);
c.stopStatusTimer();assert.equal(active.size,0);
c.dialog.quick=true;delay=3000;c.startStatusTimer();assert.equal(active.size,1);c.stopStatusTimer();
c.dialog.quick=false;c.session={role:'pending',openOnApproval:true};
delay=1500;c.startStatusTimer();assert.equal(active.size,1);c.stopStatusTimer();
console.log('Room status timer is active only while the dialog is open and visible');

// A tab may silently refresh clean content only. Any edited copy keeps conflict protection.
const begin=source.indexOf('let recordedRevision='),end=source.indexOf('function roomIdle()',begin);
assert.ok(begin>0&&end>begin);
const rooms=new Map();
const local=JSON.stringify({pages:[[{_id:1,text:'saved'}]],pi:0});
const edited=JSON.stringify({pages:[[{_id:1,text:'not yet saved'}]],pi:0});
const state=vm.createContext({crypto:globalThis.crypto,TextEncoder,bridge:()=>({}),matchesStart:async()=>false,
 session:{room:'lesson'},inWorkspace:()=>true,revision:3,baseline:local,conflicted:false,
 sessionStorage:{getItem:k=>rooms.get(k)||null,setItem:(k,v)=>rooms.set(k,v)}});
vm.runInContext(source.slice(begin,end),state);
assert.equal(await state.mayRestoreSnapshot('lesson',local,4),false);
await state.rememberSyncedSnapshot();
assert.equal(await state.mayRestoreSnapshot('lesson',local,4),true);
assert.equal(await state.mayRestoreSnapshot('lesson',local,2),false);
assert.equal(await state.mayRestoreSnapshot('other',local,4),false);
assert.equal(await state.mayRestoreSnapshot('lesson',edited,4),false);
assert.equal(await state.mayRestoreSnapshot('lesson',JSON.stringify({pages:[[]]}),4),false);
assert.ok(!rooms.get('mb311-opened:lesson').includes('saved'));
state.revision=4;state.baseline=edited;state.conflicted=true;
await state.rememberSyncedSnapshot();
assert.equal(await state.mayRestoreSnapshot('lesson',edited,5),false);
console.log('PASS clean room recovery, dirty copy and older revision protection');
