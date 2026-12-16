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
