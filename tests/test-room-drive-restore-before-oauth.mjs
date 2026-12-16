import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
const start=source.indexOf('function beginUnifiedLogin(){');
const end=source.indexOf('async function deleteTeacherData(){',start);
assert.ok(start>=0&&end>start);

function scenario({active=true,ready=false,code=0}={}){
 let renewals=0,popups=0,closes=0;
 const ctx=vm.createContext({
  teacherLoginSession:active?{teacherToken:'subject.token'}:null,
  teacherSigningIn:false,teacherDeleting:false,teacherGsiError:'',teacherGsiHost:null,
  unifiedReauthSession:null,unifiedAttempt:0,
  teacherActive:()=>!!ctx.teacherLoginSession,
  window:{mbUnifiedDrive:{ready:()=>ready},MMCO_GOOGLE_CONFIG:{clientId:'test'},
   google:{accounts:{oauth2:{initCodeClient:()=>({requestCode(){popups++;}})}}}},
  renderTeacherAuth(){},render(){},scheduleTeacherAuthClose(){closes++;},
  async renewUnifiedDrive(){renewals++;if(code)throw Object.assign(Error('Unavailable'),{code});ready=true;}
 });
 vm.runInContext(source.slice(start,end),ctx);
 return {ctx,click:()=>ctx.beginUnifiedLogin(),counts:()=>({renewals,popups,closes})};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
let s=scenario();
s.click();s.click();await settle();
assert.equal(s.counts().renewals,1);assert.equal(s.counts().popups,0);
assert.equal(s.counts().closes,1);
s.click();assert.equal(s.counts().popups,0);
s=scenario({code:503});
s.click();await settle();assert.ok(s.ctx.teacherGsiError);
s.click();await settle();assert.equal(s.counts().renewals,2);assert.equal(s.counts().popups,0);
for(const code of [401,409]){
 s=scenario({code});s.click();await settle();
 assert.equal(s.counts().popups,0);
 assert.strictEqual(s.ctx.unifiedReauthSession,s.ctx.teacherLoginSession);
 s.click();assert.equal(s.counts().popups,1);
}
s=scenario({active:false});s.click();assert.equal(s.counts().popups,1);
console.log('Unified account restores existing Drive grant before OAuth popup');
