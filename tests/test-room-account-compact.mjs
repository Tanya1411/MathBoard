import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
new vm.Script(source);
const a=source.indexOf('function renderTeacherAuth(){'),b=source.indexOf('async function call(',a);
assert.ok(a>=0&&b>a);
assert.ok(source.includes('[data-room-screen=auth][data-account-compact=true] :is(.mb-room-head,.mb-auth-emblem,[data-auth-title]){display:none!important}'));
function fixture({active=true,ready=true,error='',signing=false,deleting=false}={}){
 const fields=new Map();
 const q=k=>{if(!fields.has(k))fields.set(k,{});return fields.get(k);};
 const dialog={dataset:{},setAttribute(k,v){this[k]=v;}};
 const context=vm.createContext({q,dialog,paintTeacherMenuButton(){},teacherActive:()=>active,
 roomScreen:'auth',busy:false,window:{mbUnifiedDrive:{ready:()=>ready}},
 teacherSigningIn:signing,teacherDeleting:deleting,teacherGsiError:error,teacherGsiHost:q('[data-teacher-google]'),
 teacherLoginSession:{displayName:'Fixture'},unifiedReauthSession:null,
 cleanTeacherName:x=>x,renderAccountServices(){}});
 vm.runInContext(source.slice(a,b),context);
 context.renderTeacherAuth();
 return {dialog,q};
}
let f=fixture();assert.equal(f.dialog.dataset.accountCompact,'true');assert.equal(f.q('[data-teacher-status]').hidden,true);assert.equal(f.q('[data-teacher-logout]').hidden,false);assert.equal(f.q('[data-teacher-delete]').hidden,false);
for(const opts of [{ready:false},{error:'Google unavailable'},{signing:true},{deleting:true}]){
 f=fixture(opts);assert.equal(f.q('[data-teacher-status]').hidden,false);
}
f=fixture({active:false,ready:false});assert.equal(f.dialog.dataset.accountCompact,'false');assert.equal(f.q('[data-teacher-status]').hidden,false);assert.equal(f.q('[data-teacher-logout]').hidden,true);
console.log('PASS: compact signed-in menu keeps login and error messages available');
