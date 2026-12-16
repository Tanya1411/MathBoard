import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const core=readFileSync(new URL('../public/board-core-v718.js',import.meta.url),'utf8');
const start=core.indexOf('function recoverRegistry(storage)');
const end=core.indexOf('try{rows=recoverRegistry(localStorage);}',start);
assert.ok(start>=0&&end>start);
const KEY='mathboard-personal-tabs-v1';
const a='a'.repeat(32),b='b'.repeat(32),c='c'.repeat(32);
const make=(extra={})=>JSON.stringify({pages:[[]],lessonV4:{title:'Мій урок математики',grade:'5–9 клас',pages:[{title:'Сторінка 1',notes:''}]},...extra});
const context=vm.createContext({KEY,valid:id=>id==='default'||/^[a-f0-9]{32}$/.test(id)});
vm.runInContext(core.slice(start,end),context);
function storage(entries){const map=new Map(entries);return {length:map.size,key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null};}
let recovered=context.recoverRegistry(storage([
 [KEY,JSON.stringify([{id:a,name:'Перша дошка'},{id:a,name:'duplicate'}])],
 ['mathboard-v1:board:'+a,make()],
 ['mathboard-v1:board:'+b,make({lessonV4:{title:'Відновлений урок'}})],
 ['mathboard-v1:board:'+c,'damaged'],
 ['mathboard-v1:workspace:'+a,make()],
 ['mathboard-deleted-board:'+a,make()],
 ['mathboard-v1-before-import:board:'+b,make()]
]));
assert.equal(recovered.length,3);
assert.equal(recovered[0].name,'Перша дошка');
assert.equal(recovered[1].id,b);assert.equal(recovered[1].name,'Відновлений урок');
assert.equal(recovered[2].id,c);
recovered=context.recoverRegistry(storage([[KEY,'damaged'],['mathboard-v1',make()]]));
assert.equal(recovered.length,1);assert.equal(recovered[0].id,'default');
assert.equal(context.meaningfulBoard(make()),false);
for(const extra of [{pages:[[],[]]},{lessonV4:{title:'Мій власний урок'}},{lessonV4:{grade:'8 клас'}},{lessonV4:{pages:[{title:'Алгебра'}]}},{lessonV4:{pages:[{notes:'Нотатки'}]}}]){
 assert.equal(context.meaningfulBoard(make(extra)),true);
}
assert.equal(context.meaningfulBoard('damaged'),true);
const fStart=core.indexOf('function flush(){try{clearTimeout(htm);window.mb19?.finishStickyText?.();');
const fEnd=core.indexOf('window.mb97SaveBeforeReload=',fStart);
assert.ok(fStart>=0&&fEnd>fStart);
const calls=[];
const flushContext=vm.createContext({htm:1,tp:true,txt:{value:'unfinished'},mbDirty:true,clearTimeout(){},window:{mb19:{finishStickyText(){calls.push('sticky-text')},finishStickyNeat(){calls.push('sticky-ink')}},mb36Neat:{finish(){calls.push('neat')}}},commitText(){calls.push('text')},commitHist(){calls.push('history')},mbPersist(){calls.push('persist');flushContext.mbDirty=false;},mbStatus(){}});
vm.runInContext(core.slice(fStart,fEnd),flushContext);
assert.equal(flushContext.flush(),true);
assert.deepEqual(calls,['sticky-text','text','sticky-ink','neat','history','persist']);
console.log('Local board registry recovers orphaned snapshots and final flush preserves unfinished edits');
