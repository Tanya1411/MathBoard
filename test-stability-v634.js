const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/sw.js','utf8');
let count=0;const eq=(a,b)=>{assert.deepEqual(a,b);count++};
async function test({listFail=false,deleteFail=false,syncFail=false,claimFail=false}={}){
 const scope='https://example.test/',prefix='mmco-mathboard:'+scope+':',current=source.match(/CACHE=PREFIX\+'([^']+)'/)[1],events={},deleted=[];let claims=0;
 const caches={keys:async()=>{if(listFail)throw Error('list');return [prefix+'old1',prefix+'old2',prefix+current,'foreign']},delete(k){deleted.push(k);if(k.endsWith('old1')&&syncFail)throw Error('sync delete');if(k.endsWith('old1')&&deleteFail)return Promise.reject(Error('delete'));return Promise.resolve(true)}};
 const self={registration:{scope},location:{origin:new URL(scope).origin},addEventListener:(k,f)=>events[k]=f,clients:{claim:async()=>{claims++;if(claimFail)throw Error('claim')}}};
 vm.runInNewContext(source,{self,URL,caches,Response});let p;events.activate({waitUntil:x=>p=x});if(claimFail){await assert.rejects(p,/claim/);count++}else await p;
 eq(claims,1);eq(deleted,listFail?[]:[prefix+'old1',prefix+'old2']);
}
(async()=>{for(const opts of [{},{listFail:true},{deleteFail:true},{syncFail:true},{claimFail:true},{deleteFail:true,claimFail:true}])await test(opts);console.log(count+' assertions passed')})().catch(e=>{console.error(e);process.exitCode=1});
