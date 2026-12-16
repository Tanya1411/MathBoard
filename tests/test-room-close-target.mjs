import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/board-core-v718.js',import.meta.url),'utf8');
const start=source.indexOf('function close(id){',source.indexOf('window.mb710Boards={'));
const end=source.indexOf('const drive=window.mb710Drive,authorized=',start);
assert.ok(start>=0&&end>start);
const closePrefix=source.slice(start,end)+'return "confirm";}';
function fixture({raw='empty',fail=false,flush=true,dialog=false}={}){
 const reads=[],closed=[],messages=[],analyzed=[];
 const context=vm.createContext({
  rows:[{id:'a'},{id:'b'},{id:'c'}],
  document:{querySelector:()=>dialog},
  window:{mb710Boards:{flush:()=>flush,list:()=>{throw Error('must not enumerate other boards')}}},
  storageKey:id=>'board:'+id,
  localStorage:{getItem(key){reads.push(key);if(fail)throw Error('storage error');return raw}},
  empty:()=> 'empty',
  meaningfulBoard:value=>{analyzed.push(value);return value!=='empty'},
  closeLocal:id=>closed.push(id),tell:msg=>messages.push(msg)
 });
 vm.runInContext(closePrefix,context);
 return {run:()=>context.close('b'),reads,closed,messages,analyzed};
}
for(const raw of ['empty',null]){
 const f=fixture({raw});f.run();
 assert.deepEqual(f.reads,['board:b']);assert.deepEqual(f.closed,['b']);
 assert.deepEqual(f.analyzed,['empty']);
}
{
 const f=fixture({raw:'populated'});assert.equal(f.run(),'confirm');
 assert.deepEqual(f.reads,['board:b']);assert.deepEqual(f.closed,[]);
}
{
 const f=fixture({fail:true});f.run();
 assert.deepEqual(f.reads,['board:b']);assert.deepEqual(f.closed,[]);
 assert.match(f.messages[0],/залишилася відкритою/);
}
for(const options of [{flush:false},{dialog:true}]){
 const f=fixture(options);f.run();assert.deepEqual(f.reads,[]);assert.deepEqual(f.closed,[]);
}
console.log('Close reads only the selected board and preserves it on storage errors');

 // Exercise the actual storage guard and meaningful-board classifier, not just stubs.
 const boardsStart=source.indexOf('window.mb710Boards={');
 const boardsEnd=source.indexOf('function close(id){',boardsStart);
 const boardsSource=source.slice(boardsStart,boardsEnd);
 const storageContext=vm.createContext({
  window:{mb97SaveBeforeReload:()=>true},active:'a',rows:[],
  storageKey:id=>'board:'+id,localStorage:{getItem(){throw Error('storage blocked')}}
 });
 vm.runInContext(boardsSource,storageContext);
 assert.equal(storageContext.window.mb710Boards.flush('b'),false);
 assert.equal(storageContext.window.mb710Boards.flush('a'),true);
 storageContext.window.mb97SaveBeforeReload=()=>{throw Error('flush failed')};
 assert.equal(storageContext.window.mb710Boards.flush('a'),false);
 const meaningfulStart=source.indexOf('function meaningfulBoard(raw){');
 const meaningfulEnd=source.indexOf('try{rows=recoverRegistry(localStorage);}',meaningfulStart);
 assert.ok(meaningfulStart>=0&&meaningfulEnd>meaningfulStart);
 const classification=vm.createContext({});
 vm.runInContext(source.slice(meaningfulStart,meaningfulEnd),classification);
 for(const raw of ['{}','null','[]','{"pages":[]}','{"pages":[null]}','broken']){
  assert.equal(classification.meaningfulBoard(raw),true,raw);
 }
 assert.equal(classification.meaningfulBoard('{"pages":[[]]}'),false);
 assert.equal(classification.meaningfulBoard('{"pages":[[{}]]}'),true);
 const switchStart=source.indexOf('function switchTo(id){',meaningfulEnd);
 const switchEnd=source.indexOf('function add(){',switchStart);
 assert.ok(switchStart>=0&&switchEnd>switchStart);
 const switchSource=source.slice(switchStart,switchEnd);
 assert.match(switchSource,/oldRaw=mbLastSaved;oldState=capture\(oldRaw\)/);
 assert.doesNotMatch(switchSource,/oldRaw=full\(\)/);
 console.log('Storage failures and malformed snapshots are guarded; switch reuses saved snapshot');
