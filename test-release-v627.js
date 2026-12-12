const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let n=0;function eq(a,b){assert.deepEqual(a===undefined?a:JSON.parse(JSON.stringify(a)),b===undefined?b:JSON.parse(JSON.stringify(b)));n++}function ok(a){assert.ok(a);n++}
const root=__dirname,site=fs.readFileSync(root+'/site.js','utf8'),sw=fs.readFileSync(root+'/sw.js','utf8');
const snippet=site.split('// mb627-update-start')[1].split('// mb627-update-end')[0];
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve()};
function emitter(obj={}){const listeners={};return Object.assign(obj,{addEventListener(k,fn){(listeners[k]??=[]).push(fn)},emit(k){for(const fn of listeners[k]||[])fn()}})}
function ui({controller=true,existing=false,secure=true,fail=false}={}){
 let finish,buttons=[],confirm=true,refresh=0,messages=[],register=0,updates=0;const status={};const reg=emitter({installing:null,waiting:null,update(){updates++;return Promise.resolve()}});
 const worker=()=>emitter({state:'installing',postMessage(v){messages.push(v)}});
 const nav=emitter({controller:controller?{}:null,register(){register++;return new Promise((resolve,reject)=>{finish=()=>fail?reject(Error('registration')):resolve(reg)})},ready:Promise.resolve(reg)});
 const panel={style:{},append(...children){this.children=children}};
 const document={createElement(tag){if(tag==='div')return panel;const el={setAttribute(){}};if(tag==='button')buttons.push(el);return el},querySelector(){return {append(){}}}};
 if(existing){reg.waiting=worker();reg.waiting.state='installed'}
 vm.runInNewContext(snippet,{navigator:{serviceWorker:nav,onLine:true},location:{protocol:secure?'https:':'file:',hostname:'example.test',reload(){refresh++}},document,status,confirm:()=>confirm});
 return {reg,nav,worker,panel,status,buttons,finish:()=>finish(),setConfirm:v=>confirm=v,counts:()=>({refresh,messages,register,updates})};
}
async function uiTests(){
 let a=ui();await flush();eq(a.counts().register,1);eq(a.panel.hidden,true);a.finish();await flush();eq(a.counts().updates,1);ok(a.status.textContent.includes('активний'));
 let w=a.worker();a.reg.installing=w;a.reg.emit('updatefound');a.reg.waiting=w;w.state='installed';w.emit('statechange');eq(a.panel.hidden,false);let [apply,reload]=a.buttons;eq(reload.hidden,true);a.setConfirm(false);apply.onclick();eq(a.counts().messages.length,0);a.setConfirm(true);apply.onclick();apply.onclick();eq(a.counts().messages,[{type:'MB_ACTIVATE_UPDATE'}]);eq(apply.disabled,true);a.nav.emit('controllerchange');eq(reload.hidden,false);eq(a.counts().refresh,0);reload.onclick();eq(a.counts().refresh,1);
 a=ui({existing:true});await flush();a.finish();await flush();eq(a.panel.hidden,false);a.nav.emit('controllerchange');eq(a.buttons[1].hidden,false);eq(a.counts().refresh,0);
 a=ui({controller:false,existing:true});await flush();a.finish();await flush();eq(a.panel.hidden,true);a.nav.controller={};a.reg.waiting=null;a.nav.emit('controllerchange');eq(a.panel.hidden,true);
 a=ui({existing:true});await flush();a.finish();await flush();a.reg.waiting.postMessage=()=>{throw Error('failed')};a.buttons[0].onclick();eq(a.buttons[0].disabled,false);ok(a.panel.children[0].textContent.includes('Не вдалося'));a.reg.waiting.postMessage=()=>{};a.buttons[0].onclick();w=a.reg.waiting;a.reg.waiting=null;w.state='redundant';w.emit('statechange');eq(a.buttons[0].hidden,true);ok(a.panel.children[0].textContent.includes('не активовано'));
 a=ui({fail:true});await flush();a.finish();await flush();ok(a.status.textContent.includes('Не вдалося'));eq(a.panel.hidden,true);
 a=ui({secure:false});await flush();eq(a.counts().register,0);ok(a.status.textContent.includes('HTTPS'));
}
async function swTests(){
 const events={},entries=new Map(),scope='https://example.test/',deleted=[];let offline=false,code=200,readFail=false,writeFail=false,coreFail=false,optionalFail=false,claimed=false,activated=false,fetches=0;
 const key=p=>new URL(p,scope).href;const c={addAll:async paths=>{if(coreFail)throw Error('core');for(const p of paths)entries.set(key(p),new Response('cached '+p))},add:p=>{if(optionalFail&&p.includes('help.webp'))throw Error('optional');entries.set(key(p),new Response('cached '+p));return Promise.resolve()},match:async k=>{if(readFail)throw Error('cache');return entries.get(k)?.clone()},put:async(k,v)=>{if(writeFail)throw Error('write');entries.set(k,v)}};
 const self={registration:{scope},location:{origin:new URL(scope).origin},addEventListener:(k,f)=>events[k]=f,clients:{claim:async()=>{claimed=true}},skipWaiting:async()=>{activated=true}};
 vm.runInNewContext(sw,{self,URL,Response,caches:{open:async()=>c,keys:async()=>['mmco-mathboard:'+scope+':v626-site2','foreign'],delete:async k=>deleted.push(k)},fetch:async(u,o)=>{if(o?.cache==='reload'){if(coreFail)throw Error('core');if(optionalFail&&u.includes('help.webp'))throw Error('optional');return new Response('cached '+u)}fetches++;if(offline)throw Error('offline');return new Response('network '+code,{status:code})}});
 async function wait(k,extra={}){let p;events[k]({...extra,waitUntil:x=>p=x});return await p}
 async function request(path,method='GET',mode='navigate'){let p;events.fetch({request:{url:key(path),method,mode,redirect:'follow'},respondWith:x=>p=x});return await p}
 coreFail=true;await assert.rejects(wait('install'));n++;coreFail=false;optionalFail=true;await wait('install');eq(entries.size,25);ok(entries.has(key('google-workspace.js')));ok(entries.has(key('board')));ok(!entries.has(key('assets/help.webp')));
 await wait('message',{data:{type:'MB_ACTIVATE_UPDATE'}});ok(activated);await wait('activate');ok(claimed);eq(deleted,['mmco-mathboard:'+scope+':v626-site2']);
 eq(await (await request('board.html')).text(),'network 200');for(const s of [502,503,504]){code=s;eq(await (await request('board')).text(),'network 200')}for(const s of [403,404]){code=s;eq((await request('board')).status,s)}
 offline=true;eq(await (await request('board.html')).text(),'network 200');eq(await request('board','POST'),undefined);eq(await request('https://external.test/board'),undefined);eq(await request('unknown'),undefined);
 offline=false;code=200;readFail=true;writeFail=true;eq(await (await request('assets/board.webp','GET','cors')).text(),'network 200');eq(await (await request('board')).text(),'network 200');code=503;eq((await request('board')).status,503);offline=true;await assert.rejects(request('board'),/offline/);n++;
}
(async()=>{await uiTests();await swTests();console.log(n+' assertions passed')})().catch(e=>{console.error(e);process.exitCode=1});
