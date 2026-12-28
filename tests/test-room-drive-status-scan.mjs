import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/google-drive.js',import.meta.url),'utf8');
new vm.Script(source);
const start=source.indexOf("  let label='',detail='',state='idle';",source.indexOf(' function allStatusUI(){'));
const end=source.indexOf('  if(el.textContent!==label)',start);
assert.ok(start>=0&&end>start);
const run=new vm.Script('(function(){'+source.slice(start,end)+'return {label,detail,state};})()');
const row={id:'a',name:'Дошка',raw:'snapshot',meaningful:true};
function fixture(options={}){
 let scans=0;
 const context=vm.createContext({
  room:options.room?{state:()=>options.room}:null,allConfirmed:new Map(options.confirmed||[]),allErrors:new Map(options.errors||[]),
  allManualError:options.manualError||'',authOK:()=>options.auth!==false,
  navigator:{onLine:options.online!==false},allBusy:!!options.busy,allManualPending:options.manual||0,
  allBoards:()=>({active:()=>row.id,list:()=>{scans++;if(options.fail)throw Error('storage error');return options.rows||[row]}})
 });
 const status=run.runInContext(context);
 return {status,scans};
}
for(const [options,state,pattern] of [
 [{auth:false},'idle',/не підключено/],
 [{online:false},'error',/Немає мережі/],
 [{busy:true},'saving',/Збереження/],
 [{manual:1},'saving',/Збереження/]
]){
 const f=fixture({...options,fail:true});assert.equal(f.scans,0);
 assert.equal(f.status.state,state);assert.match(f.status.label,pattern);
}
const confirmed=[[row.id,{raw:row.raw,name:row.name,at:Date.now()}]];
for(const [options,state] of [
 [{},'pending'],[{confirmed},'saved'],[{rows:[]},'idle'],
 [{errors:[[row.id,{message:'conflict'}]]},'error'],[{fail:true},'error'],
 [{confirmed,rows:[{...row,name:'Нова назва'}]},'pending']
]){
 const f=fixture(options);assert.equal(f.scans,1);assert.equal(f.status.state,state);
}
// A shared board has its own state and never reads the personal boards.
for(const [room,state] of [[{at:0,pending:true},'pending'],[{at:Date.now()},'saved'],[{at:0,saving:true},'saving'],[{at:0,error:'quota'},'error'],[{at:0},'idle']]){
 const f=fixture({room,fail:true});assert.equal(f.scans,0);assert.equal(f.status.state,state);
}
assert.match(fixture({confirmed,online:false}).status.detail,/Останнє підтверджене/);
console.log('Drive status skips unrelated board reads when disconnected, offline or saving');
