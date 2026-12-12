const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/sw.js','utf8');let n=0;function eq(a,b){assert.equal(a,b);n++}
async function scenario({status=200,writeFail=false,readFail=false}={}){
 const scope='https://test.example/',asset=scope+'assets/help.webp',entries=new Map(),events={};let offline=false,calls=0,puts=0,installing=true;
 const cache={addAll:async paths=>{for(const p of paths)entries.set(new URL(p,scope).href,new Response('core'))},add:async p=>{if(p.includes('help.webp'))throw Error('optional unavailable');entries.set(new URL(p,scope).href,new Response('optional'))},match:async k=>{if(readFail)throw Error('read');return entries.get(k)?.clone()},put:async(k,v)=>{if(installing){entries.set(k,v);return}puts++;if(writeFail)throw Error('write');entries.set(k,v)}};
 const self={registration:{scope},location:{origin:new URL(scope).origin},addEventListener:(k,f)=>events[k]=f};
 vm.runInNewContext(src,{self,URL,Response,caches:{open:async()=>cache},fetch:async(u,o)=>{if(o?.cache==='reload'){if(u.includes('help.webp'))throw Error('optional unavailable');return new Response('precache')}calls++;if(offline)throw Error('offline');return new Response('network',{status})}});
 let install;events.install({waitUntil:p=>install=p});await install;installing=false;eq(entries.has(asset),false);
 const request=()=>{let result;events.fetch({request:{url:asset,method:'GET',mode:'cors',redirect:'follow'},respondWith:p=>result=p});return result};
 const response=await request();eq(response.status,status);eq(await response.text(),'network');eq(calls,1);eq(puts,status===200?1:0);eq(entries.has(asset),status===200&&!writeFail);
 offline=true;if(status===200&&!writeFail&&!readFail){eq(await (await request()).text(),'network');eq(calls,1)}else{await assert.rejects(request(),/offline/);n++;eq(calls,2)}
}
(async()=>{for(const opts of [{},{writeFail:true},{readFail:true},{status:404},{status:503}])await scenario(opts);console.log(n+' assertions passed')})().catch(e=>{console.error(e);process.exitCode=1});
