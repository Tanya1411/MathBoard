import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/google-drive.js',import.meta.url),'utf8');
new vm.Script(source);
const start=source.indexOf(' async function allScan(');
const end=source.indexOf(' function allRetryable(',start);
assert.ok(start>=0&&end>start);
const row={id:'a',raw:'snapshot',name:'Board',meaningful:true};
let rows=[row],refreshes=[],saves=[],kicks=0;
const context=vm.createContext({
 allAllowed:()=>true,authOK:()=>true,navigator:{onLine:true},
 allManualPending:0,allCurrentJob:null,busy:false,syncing:false,archiving:false,dialog:null,authAttempt:null,
 allBoards:()=>({list:()=>rows}),allConfirmed:new Map(),allAdopted:new Map(),allErrors:new Map(),allPaused:new Set(),allBusy:false,
 refresh:()=>refreshes.push(context.allBusy),allKick:()=>kicks++,
 allSaveWithRetry:async(r,force,recover)=>{saves.push([r.id,force,recover]);context.allConfirmed.set(r.id,{raw:r.raw,name:r.name});}
});
vm.runInContext(source.slice(start,end),context);
async function run(...args){refreshes=[];saves=[];kicks=0;await context.allScan(...args);assert.equal(context.allBusy,false);assert.equal(context.allCurrentJob,null);assert.equal(kicks,1);}
await run();
assert.deepEqual(refreshes,[true,false]);assert.deepEqual(saves,[['a',false,false]]);
await run();
assert.deepEqual(refreshes,[]);assert.deepEqual(saves,[]);
rows=[{...row,name:'Renamed'}];
await run();assert.deepEqual(saves,[['a',false,false]]);
rows=[{...row,raw:'edited'}];
context.allPaused.add('a');
await run();assert.deepEqual(refreshes,[]);assert.deepEqual(saves,[]);
context.allPaused.clear();
context.allErrors.set('a',{raw:'edited',name:row.name,at:Date.now()});
await run();assert.deepEqual(refreshes,[]);assert.deepEqual(saves,[]);
context.allErrors.get('a').at=Date.now()-31000;
await run();assert.deepEqual(refreshes,[true,false]);assert.deepEqual(saves,[['a',false,false]]);
await run('a',true,true);assert.deepEqual(saves,[['a',true,true]]);
rows=[];await run();assert.deepEqual(refreshes,[]);assert.deepEqual(saves,[]);
console.log('Drive idle scans skip UI churn; changes, retries and forced saves remain active');
