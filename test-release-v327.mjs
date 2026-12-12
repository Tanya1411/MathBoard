import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const base=new URL('./',import.meta.url), read=f=>fs.readFileSync(new URL(f,base),'utf8');
const src=read('sw.js'), events={}, entries=new Map(), oldKeys=['mmco-mathboard:https://example.test/:v337-learning-release','unrelated'];
const scope='https://example.test/', cache={addAll:async paths=>{for(const p of paths)entries.set(new URL(p,scope).href,new Response('cached '+p))},add:async p=>{entries.set(new URL(p,scope).href,new Response('cached '+p))},match:async k=>entries.get(k)?.clone(),put:async(k,v)=>entries.set(k,v)};
let status=200, offline=false, deleted=[], claimed=false, activated=false;
const self={registration:{scope},location:{origin:new URL(scope).origin},addEventListener:(k,fn)=>events[k]=fn,clients:{claim:async()=>{claimed=true}},skipWaiting:async()=>{activated=true}};
vm.runInNewContext(src,{self,URL,Response,caches:{open:async()=>cache,keys:async()=>oldKeys,delete:async k=>deleted.push(k)},fetch:async()=>{if(offline)throw Error('offline');return new Response('network '+status,{status})}});
const wait=async(type,extra={})=>{let p;events[type]({...extra,waitUntil:x=>p=x});await p};
await wait('install');assert.equal(entries.size,26);assert.ok(entries.has(scope+'google-workspace.js'));
for(const url of entries.keys()){const p=new URL(url).pathname.slice(1);const path=({'':'index.html',board:'board.html',privacy:'privacy.html'})[p]??p;assert.ok(fs.existsSync(new URL(path,base)),path)}
await wait('message',{data:{type:'MB_ACTIVATE_UPDATE'}});assert.ok(activated);await wait('activate');assert.ok(claimed);assert.deepEqual(deleted,[oldKeys[0]]);
async function request(path,{method='GET',mode='navigate'}={}){let p;events.fetch({request:{url:new URL(path,scope).href,method,mode,redirect:'follow'},respondWith:x=>p=x});return p?await p:undefined}
assert.equal(await (await request('board.html')).text(),'network 200');
for(const s of [502,503,504]){status=s;assert.equal(await (await request('board')).text(),'network 200')}
status=404;assert.equal((await request('board')).status,404);status=403;assert.equal((await request('board')).status,403);
offline=true;assert.equal(await (await request('board.html')).text(),'network 200');assert.equal(await request('board',{method:'POST'}),undefined);assert.equal(await request('https://external.test/board'),undefined);assert.equal(await request('unknown'),undefined);
const version=read('board.html').match(/<title>MathBoard — математична дошка v(\d+)<\/title>/)?.[1];assert.ok(version);
for(const [file,pattern] of [['index.html',`сайт v${version} / дошка v${version}`],['index.html',`site.js?v=${version}`],['index.html',`v${version} · Оновлення`],['site.js',`Сайт v${version} / дошка v${version}`],['sw.js',`v${version}-site`]]) assert.ok(read(file).includes(pattern),file+': '+pattern);
console.log(`PASS v${version}: 25 precache resources, route aliases, 502/503/504 fallback, offline fallback, 403/404 preserved, unrelated requests bypass, cache activation and release versions`);
