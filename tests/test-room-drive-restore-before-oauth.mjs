import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
const start=source.indexOf('function beginUnifiedLogin(allServices=false){');
const end=source.indexOf('async function deleteTeacherData(){',start);
assert.ok(start>=0&&end>start);

function scenario({active=true,ready=false,code=0}={}){
 let renewals=0,popups=0,closes=0,requested=null;
 const ctx=vm.createContext({
  teacherLoginSession:active?{teacherToken:'subject.token'}:null,
  teacherSigningIn:false,teacherDeleting:false,teacherGsiError:'',teacherGsiHost:null,
  unifiedReauthSession:null,unifiedAttempt:0,workspaceScopes:{classroom:['classroom-test'],calendar:['calendar-test']},
  teacherActive:()=>!!ctx.teacherLoginSession,
  window:{mbUnifiedDrive:{ready:()=>ready},MMCO_GOOGLE_CONFIG:{clientId:'test',classroomEnabled:true,calendarEnabled:true},
   google:{accounts:{oauth2:{initCodeClient:options=>{requested=options;return {requestCode(){popups++;}}}}}}},
  renderTeacherAuth(){},render(){},scheduleTeacherAuthClose(){closes++;},
  async renewUnifiedDrive(){renewals++;if(code)throw Object.assign(Error('Unavailable'),{code});ready=true;}
 });
 vm.runInContext(source.slice(start,end),ctx);
 return {ctx,click:(all=false)=>ctx.beginUnifiedLogin(all),requested:()=>requested,counts:()=>({renewals,popups,closes})};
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
s=scenario({active:true,ready:true});s.click(true);assert.equal(s.counts().popups,1);assert.equal(s.counts().renewals,0);assert.ok(s.requested().scope.includes('classroom-test'));assert.ok(s.requested().scope.includes('calendar-test'));assert.ok(s.requested().scope.includes('drive.file'));assert.equal(s.requested().include_granted_scopes,true);
s=scenario({active:false});s.click();assert.ok(!s.requested().scope.includes('classroom-test'));assert.ok(s.requested().scope.includes('drive.file'));
s=scenario({active:false});s.click({type:'click'});assert.ok(!s.requested().scope.includes('classroom-test'),'DOM click event must not request optional scopes');
console.log('Unified account restores existing Drive grant before OAuth popup');

s=scenario({active:true,ready:true});s.click('classroom-create');assert.equal(s.counts().popups,1);assert.ok(s.requested().scope.includes('https://www.googleapis.com/auth/classroom.courses'));assert.ok(!s.requested().scope.includes('calendar-test'));
s=scenario({active:false});s.click('classroom-create');assert.equal(s.counts().popups,0);
