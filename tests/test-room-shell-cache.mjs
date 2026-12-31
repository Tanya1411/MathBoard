import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
const scope='https://mathboard.test/';
const handlers=new Map();
const stored=new Map();
const requests=[];
let offline=false;
const cache={
  async match(key){return stored.get(key)?.clone();},
  async put(key,response){stored.set(key,response.clone());},
  async delete(key){return stored.delete(key);}
};
vm.runInNewContext(source,{
  self:{registration:{scope},location:{origin:new URL(scope).origin},
    addEventListener(type,fn){handlers.set(type,fn);}},
  caches:{async open(){return cache;}},
  URL,Response,Promise,
  async fetch(request,options){
    requests.push({url:typeof request==='string'?request:request.url,cache:options?.cache});
    if(offline)throw new Error('offline');
    return new Response('current version');
  }
});
async function load(path){
  let response,finished;
  handlers.get('fetch')({
    request:{url:new URL(path,scope).href,method:'GET',mode:'same-origin',
      cache:'default',redirect:'follow',headers:new Headers()},
    respondWith(p){response=p;},
    waitUntil(p){finished=p;}
  });
  assert.ok(response,'resource should be handled by the service worker');
  const text=await (await response).text();
  await finished;
  return text;
}
for(const path of ['board-core-v718.js','board-layout-v715.css']){
  const key=new URL(path,scope).href;
  stored.set(key,new Response('obsolete version'));
  assert.equal(await load(path),'current version');
  assert.equal(requests.at(-1).url,key);
  assert.equal(requests.at(-1).cache,'no-cache');
  assert.equal(await stored.get(key).clone().text(),'current version');
  offline=true;
  assert.equal(await load(path),'current version');
  offline=false;
}
assert.equal(requests.length,4);
console.log('Board core and layout are revalidated online and retained offline.');
for(const path of ['pdf-ocr-v1.js','vendor/ocr-6.0.0/core.js','vendor/ocr-6.0.0/ukr.traineddata','vendor/ocr-6.0.0/eng.traineddata']){
  const before=requests.length;
  assert.equal(await load(path),'current version');
  offline=true;
  assert.equal(await load(path),'current version');
  offline=false;
  assert.equal(requests.length,before+1);
}
console.log('OCR worker and language files are cached on demand.');

// These paths are changed in place between releases, including on first visits
// before the service worker controls the page.
const headers=readFileSync(new URL('../public/_headers',import.meta.url),'utf8');
const board=readFileSync(new URL('../public/board.html',import.meta.url),'utf8');
const core=board.match(/src="\.\/(board-core-v\d+\.js)"/)?.[1];
const layout=board.match(/href="\.\/(board-layout-v\d+\.css)"/)?.[1];
assert.ok(core&&layout);
const policies=new Map();let route;
for(const line of headers.split(/\r?\n/)){
 if(line.startsWith('/'))route=line.trim();
 else if(route&&/^\s+Cache-Control:/i.test(line))policies.set(route,line.split(':').slice(1).join(':').trim());
}
for(const path of ['/'+core,'/'+layout,'/action-dialogs.js','/google-drive.js','/google-workspace.js','/rooms.js','/topic-tasks.js','/nmt-score.js','/nmt-variant.js','/task-check.js','/fraction-field.js','/task-panel.js','/board-pages.js','/limits.js','/homework.js','/board','/board.html','/terms','/terms.html']){
 assert.equal(policies.get(path),'no-cache',path+' must revalidate');
}
console.log('Mutable runtime HTTP resources revalidate before service-worker control.');
