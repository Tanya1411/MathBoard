const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;function eq(a,b){assert.equal(a,b);n++}async function rejects(p,r){await assert.rejects(p,r);n++}
const tick=()=>new Promise(r=>setImmediate(r));
function env(){let raw='original',resolveGet,resolveSave,saves=[],loads=[],open=true,failSave=false;const c={current:()=>raw,mbRecoveryBlocked:false,get:()=>new Promise(r=>resolveGet=r),save:(r)=>{saves.push(r);return new Promise((res,rej)=>resolveSave=()=>failSave?rej(Error('disk')):res())},info:()=>({title:'test'}),mbValidateLesson:r=>{if(r==='bad')throw Error('invalid')},mbLoadLesson:r=>{loads.push(r);raw=r;return true}};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('let mb628Restoring=false;'),src.indexOf('function open(){if(document.getElementById(\'mb129-lab\'))')),c);return {c,run:()=>c.restoreCopy('test',()=>open),raw:v=>raw=v,get:v=>resolveGet(v===null?null:{raw:v}),save:()=>resolveSave(),saves,loads,close:()=>open=false,fail:()=>failSave=true};}
(async()=>{
let a=env(),p=a.run();a.get('target');await tick();eq(a.saves[0],'original');a.save();eq(await p,true);eq(a.loads[0],'target');
a=env();p=a.run();a.raw('edit');a.get('target');await rejects(p,/змінився/);eq(a.saves.length,0);eq(a.loads.length,0);
a=env();p=a.run();a.get('target');await tick();a.raw('edit during save');a.save();await rejects(p,/змінився/);eq(a.loads.length,0);
a=env();p=a.run();await rejects(a.run(),/вже триває/);a.get('target');await tick();a.close();a.save();await rejects(p,/скасовано/);eq(a.loads.length,0);
a=env();p=a.run();a.get('bad');await rejects(p,/invalid/);eq(a.saves.length,0);p=a.run();a.get(null);await rejects(p,/не знайдено/);
a=env();p=a.run();a.get('target');await tick();a.fail();a.save();await rejects(p,/disk/);eq(a.loads.length,0);
a=env();a.c.mbRecoveryBlocked=true;p=a.run();a.get('target');eq(await p,true);eq(a.saves.length,0);eq(a.loads[0],'target');
a=env();p=a.run();a.c.mbRecoveryBlocked=true;a.get('target');await rejects(p,/змінився/);eq(a.loads.length,0);
const flush=src.slice(src.indexOf('function flush(){try{clearTimeout(htm)'),src.indexOf('window.mb97SaveBeforeReload='));
function lifecycle({fail=false,dirty=false,writeFail=false,text=false}={}){let commits=0,writes=0,status='',handlers={};const c={htm:0,clearTimeout(){},tp:text,txt:{value:'text'},commitText(){commits++},commitHist(){if(fail)throw Error('bad')},mbDirty:dirty,mbPersist(){writes++;c.mbDirty=writeFail},mbStatus:(s)=>status=s,window:{addEventListener:(k,f)=>handlers[k]=f}};vm.createContext(c);vm.runInContext(flush,c);const before=src.match(/window.addEventListener\('beforeunload',function\(e\)\{if\(!flush\(\)\)\{e.preventDefault\(\);e.returnValue=''\}\}\);/)[0];vm.runInContext(before,c);let prevented=false;handlers.beforeunload({preventDefault(){prevented=true}});return {prevented,commits,writes,status,dirty:c.mbDirty};}
let b=lifecycle({dirty:true,text:true});eq(b.prevented,false);eq(b.writes,1);eq(b.commits,1);b=lifecycle({fail:true});eq(b.prevented,true);eq(b.dirty,true);eq(b.status,'error');b=lifecycle({dirty:true,writeFail:true});eq(b.prevented,true);eq(b.writes,1);b=lifecycle();eq(b.prevented,false);eq(b.writes,0);
console.log(n+' assertions passed');
})().catch(e=>{console.error(e);process.exitCode=1});
