import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import entry,{previewOrigin,PreviewRoom} from '../room-worker/board-preview.mjs';
import {buildPreview} from '../scripts/board-preview.mjs';

const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
const marker=config.previews.vars.MB_VIDEO_PREVIEW;
assert.equal(config.durable_objects,undefined);
assert.deepEqual(config.previews.durable_objects.bindings,[{name:'PREVIEW_ROOMS',class_name:'PreviewRoom'}]);
assert.equal(config.vars,undefined);
const dir=mkdtempSync(join(tmpdir(),'mb-branch-check-'));
try{
 const base=pathToFileURL(dir+'/');
 assert.equal(buildPreview('main',base),false);
 assert.equal(buildPreview('test/other',base),false);
 assert.equal(buildPreview(marker,base),true);
 for(const origin of [previewOrigin,'https://mathboard.pp.ua',previewOrigin+'.invalid']){
  const window={};
  for(const file of ['rooms-config.js','google-config.js']){
   const code=readFileSync(new URL(file,base),'utf8');
   assert.doesNotMatch(code,/mathboard-rooms\.|apps\.googleusercontent|LIVEKIT_API/);
   vm.runInNewContext(code,{window,location:{origin}});
  }
  assert.equal(window.MB_ROOMS_CONFIG.endpoint,origin===previewOrigin?origin:'');
  assert.equal(window.MMCO_GOOGLE_CONFIG.clientId,'');
 }
}finally{rmSync(dir,{recursive:true,force:true})}

let reads=0;
const env={MB_VIDEO_PREVIEW:marker,
 ASSETS:{fetch:()=>new Response('asset')},
 ROOMS:{idFromName(){throw Error('Production room access')}},
 LIVEKIT_ENABLED:'true',LIVEKIT_MODE:'cloud',
 LIVEKIT_URL:'wss://fake.livekit.cloud',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'test-only-value-not-a-real-secret',
 PREVIEW_ROOMS:{
   idFromName:name=>{assert.equal(name,'video-readiness');return name},
   get:()=>({fetch:url=>new PreviewRoom({storage:{get:async key=>{assert.equal(key,'health');reads++}}},env).fetch(new Request(url))})
 }};
globalThis.fetch=async()=>{throw Error('Unexpected external traffic')};
const check={action:'video-availability'};
function req(data=check,origin=previewOrigin,site=previewOrigin,path='/api/rooms'){
 const body=JSON.stringify(data);
 return new Request(site+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Content-Length':String(body.length)},body});
}
assert.equal(await (await entry.fetch(req(check,previewOrigin,'https://mathboard.pp.ua'),env)).text(),'asset');
assert.equal(await (await entry.fetch(req(),{...env,MB_VIDEO_PREVIEW:''})).text(),'asset');
assert.equal(await (await entry.fetch(new Request(previewOrigin+'/board'),env)).text(),'asset');
// The preview Worker must serve both PDF.js modules from the same build as the board.
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
assert.match(source(config.build.command.split(' ').at(-1)),/^sh scripts\/build-pdf\.sh$/m);
const version=source('scripts/build-pdf.sh').match(/^version=([\d.]+)$/m)[1];
const pdfDir='/vendor/pdfjs-'+version+'/';
assert.ok(source('public/board.html').includes(pdfDir));
for(const file of ['pdf.js','pdf.worker.js']){
 const url=previewOrigin+pdfDir+file;
 const request=new Request(url);
 const assets={fetch:r=>new Response(r.url)};
 const response=await entry.fetch(request,{...env,ASSETS:assets});
 assert.equal(await response.text(),url);
}
for(const data of [{action:'create'},{action:'google-login'},{action:'video-start'},{action:'video-token'},{...check,room:'x'},{...check,token:'x'},null]){
 assert.equal((await entry.fetch(req(data),env)).status,403);
}
assert.equal((await entry.fetch(req(check,'https://mathboard.pp.ua'),env)).status,403);
assert.equal((await entry.fetch(req(),{...env,PREVIEW_ROOMS:null})).status,503);
assert.equal((await entry.fetch(req(),{...env,PREVIEW_ROOMS:{idFromName(){throw Error()}}})).status,503);
assert.equal(reads,0);
const result=await entry.fetch(req(),env);
assert.equal(result.status,200);
assert.equal(result.headers.get('Cache-Control'),'no-store');
assert.deepEqual(await result.json(),{configured:false,previewReady:true});
assert.equal(reads,1);
console.log('PASS branch-only readiness: isolated room storage, no accounts, credentials, meetings or production fallback');
