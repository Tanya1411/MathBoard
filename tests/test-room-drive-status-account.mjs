import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/google-drive.js',import.meta.url),'utf8');
new vm.Script(source);
const start=source.indexOf(' function canOpenStatusAccount()');
const end=source.indexOf(' function toggleAllStatus(',start);
assert.ok(start>=0&&end>start);
assert.match(source, /data-drive-status-signin hidden/);
assert.match(source, /querySelector\('\[data-drive-status-signin\]'\)\.onclick=openStatusAccount/);
function fixture({auth=false,online=true,allowed=true,shared=false,active=false,unified=true,room=null}={}){
 const calls=[],elements={};
 for(const key of ['title','detail','signin','retry','recover'])elements['[data-drive-status-'+key+']']={};
 const context=vm.createContext({
  allAllowed:()=>allowed,roomCopy:()=>room,authOK:()=>auth,URLSearchParams,
  location:{search:shared?'?mbSharedCopy=1':''},navigator:{onLine:online},
  window:unified?{mbUnifiedAccount:{active:()=>active,open:()=>calls.push('account')}}:{},
  allStatusPanel:{querySelector:k=>elements[k]},allStatusLastState:null,
  allManualJobs:new Map(),allErrors:new Map(),allBoards:()=>({active:()=> 'a'}),
  closeAllStatus:()=>calls.push('close'),open:mode=>calls.push(mode),
  positionAllStatus:()=>{},cancelAllStatusClose:()=>{}
 });
 vm.runInContext(source.slice(start,end),context);
 context.updateAllStatusPanel({textContent:'Drive',dataset:{state:'idle',detail:'local'}});
 return {context,calls,button:elements['[data-drive-status-signin]'],retry:elements['[data-drive-status-retry]']};
}
let f=fixture();assert.equal(f.button.hidden,false);assert.equal(f.button.disabled,false);assert.match(f.button.textContent,/Увійти/);assert.equal(f.retry.hidden,true);f.context.openStatusAccount();assert.deepEqual(f.calls,['close','account']);
f=fixture({active:true});assert.match(f.button.textContent,/Відновити/);f.context.openStatusAccount();assert.deepEqual(f.calls,['close','account']);
f=fixture({unified:false});f.context.openStatusAccount();assert.deepEqual(f.calls,['close','save']);
// On a shared board the teacher gets the same way to sign in.
f=fixture({allowed:false,room:{}});assert.equal(f.button.hidden,false);f.context.openStatusAccount();assert.deepEqual(f.calls,['close','account']);
for(const opts of [{auth:true},{allowed:false},{shared:true},{online:false}]){
 f=fixture(opts);assert.ok(f.button.hidden||f.button.disabled);f.context.openStatusAccount();assert.deepEqual(f.calls,[]);
 if(opts.auth)assert.equal(f.retry.hidden,false);
}
console.log('PASS: Drive status login, account recovery, fallback and restricted modes');
