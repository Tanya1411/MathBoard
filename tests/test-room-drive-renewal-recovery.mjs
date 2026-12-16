import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/google-drive.js',import.meta.url),'utf8');
const start=source.indexOf('function canRenewUnified(){');
const end=source.indexOf('window.mbUnifiedDrive={',start);
assert.ok(start>=0&&end>start);

function setup({online=true,active=true,code=503,expired=true}={}){
 let nextId=0,renewals=0,ended=0,refreshes=0;
 const timers=new Map();
 const ctx=vm.createContext({
  token:'same-account-token',expires:Date.now()+(expired?-1000:180000),
  expiryTimer:null,unifiedDrive:true,busy:false,syncing:false,archiving:false,allBusy:false,
  navigator:{onLine:online},
  window:{mbUnifiedAccount:{active:()=>active,async renew(){
   renewals++;
   if(code)throw Object.assign(Error('Renewal failed'),{code});
   ctx.token='new-token';ctx.expires=Date.now()+3600000;ctx.watchExpiry();
  }}},
  authOK:()=>!!ctx.token&&Date.now()<ctx.expires,
  setTimeout:(fn,delay)=>{const id=++nextId;timers.set(id,{fn,delay});return id;},
  clearTimeout:id=>timers.delete(id),
  status(){},refresh(){refreshes++;},
  endSession(){ended++;ctx.token='';ctx.expires=0;}
 });
 vm.runInContext(source.slice(start,end),ctx);
 return {ctx,timers,counts:()=>({renewals,ended,refreshes}),setCode:v=>code=v,
  async tick(){assert.equal(timers.size,1);const [id,t]=timers.entries().next().value;timers.delete(id);await t.fn();}};
}
let s=setup();
s.ctx.watchExpiry();await s.tick();
assert.equal(s.ctx.token,'same-account-token');
assert.equal(s.counts().ended,0);
assert.equal([...s.timers.values()][0].delay,30000);
s.setCode(0);await s.tick();
assert.equal(s.ctx.token,'new-token');assert.equal(s.counts().renewals,2);
assert.equal(s.counts().ended,0);
s=setup({online:false});s.ctx.watchExpiry();await s.tick();
assert.equal(s.counts().renewals,0);assert.equal(s.counts().ended,0);
assert.equal([...s.timers.values()][0].delay,30000);
s.ctx.navigator.onLine=true;s.setCode(0);await s.tick();
assert.equal(s.ctx.token,'new-token');
for(const code of [401,409]){
 s=setup({code});s.ctx.watchExpiry();await s.tick();
 assert.equal(s.counts().ended,0);assert.equal(s.ctx.expires,0);
 assert.equal(s.timers.size,0);
}
s=setup({expired:false});s.ctx.recoverExpiredDrive();
assert.equal(s.ctx.expires,0);assert.equal(s.ctx.token,'same-account-token');
assert.equal([...s.timers.values()][0].delay,1000);
s.ctx.allBusy=true;await s.tick();assert.equal(s.counts().renewals,0);
assert.equal([...s.timers.values()][0].delay,10000);
s=setup({active:false});s.ctx.watchExpiry();await s.tick();assert.equal(s.counts().ended,1);
s=setup();s.ctx.watchExpiry();s.ctx.token='different-account-token';await s.tick();
assert.equal(s.counts().renewals,0);assert.equal(s.counts().ended,0);
console.log('Drive expiry recovery preserves bindings and retries transient failures');
