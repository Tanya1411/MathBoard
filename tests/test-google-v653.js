const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/google-drive.js','utf8');let checks=0;
function eq(a,b){assert.equal(a,b);checks++}
function setup(){let now=10000,seq=0,opts,requests=0,detaches=0,last='',timers=new Map();const host={open:true,querySelector(){return null}};const c={token:'',expires:0,expiryTimer:null,authAttempt:null,dialog:host,loading:null,binding:null,lessons:[],nextPage:'',listed:false,cfg:{clientId:'123-test.apps.googleusercontent.com',apiKey:'key',projectNumber:'123'},scope:'drive.file',Date:{now:()=>now},setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq},clearTimeout:i=>timers.delete(i),validConfig:()=>true,authOK:()=>!!c.token&&now<c.expires,status:m=>last=m,refresh(){},renderList(){},detach:()=>{detaches++;c.binding=null},google:{accounts:{oauth2:{hasGrantedAllScopes:r=>r.granted===true,initTokenClient:o=>{opts=o;return {requestAccessToken:p=>{eq(p.prompt,'select_account');requests++}}}}}}};c.window={google:c.google};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function adoptSession('),src.indexOf('function status('))+'\n'+src.slice(src.indexOf('function loadScript('),src.indexOf('async function request(')),c);return {c,host,timers,opts:()=>opts,last:()=>last,requests:()=>requests,detaches:()=>detaches,now:n=>now=n};}
const valid={access_token:'example-token',expires_in:3600,granted:true};
{
 const x=setup(),c=x.c;c.beginAuth();eq(x.requests(),1);c.beginAuth();eq(x.requests(),1);x.opts().callback(valid);eq(c.token,'example-token');eq(c.authAttempt,null);eq(c.expires,3580000);eq(x.timers.size,1);c.binding={id:'file'};c.lessons=[{id:'file'}];c.nextPage='next';c.listed=true;x.now(c.expires+100);[...x.timers.values()][0].fn();eq(c.token,'');eq(c.expires,0);eq(c.binding,null);eq(c.lessons.length,0);eq(c.nextPage,'');eq(c.listed,false);eq(x.detaches(),1);assert.match(x.last(),/завершився/);checks++;
}
for(const invalid of [{error:'access_denied'},{...valid,granted:false},{...valid,expires_in:'bad'},{...valid,expires_in:0},{...valid,expires_in:30},{...valid,access_token:''}]){let x=setup();x.c.beginAuth();x.opts().callback(invalid);eq(x.c.token,'');eq(x.c.authAttempt,null);eq(x.timers.size,0);}
{
 let x=setup();x.c.beginAuth();const late=x.opts();x.c.cancelAuth(x.host);x.host.open=false;x.c.dialog={open:true,querySelector(){return null}};x.c.beginAuth();late.callback(valid);eq(x.c.token,'');assert.ok(x.c.authAttempt);checks++;x.opts().callback({...valid,access_token:'new-token'});eq(x.c.token,'new-token');
}
{
 let x=setup();x.c.beginAuth();x.opts().error_callback({type:'popup_failed_to_open'});eq(x.c.authAttempt,null);assert.match(x.last(),/заблокував/);checks++;x.c.beginAuth();const cb=x.opts().callback;[...x.timers.values()][0].fn();eq(x.c.authAttempt,null);cb(valid);eq(x.c.token,'');
}
assert.match(src,/setMode\(google\.picker\.DocsViewMode\.LIST\)/);checks++;
assert.match(src,/Створення копії не підтверджено/);checks++;
console.log(checks+' assertions passed');
