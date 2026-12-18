import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {previewConfig,productionGoogleClient,renderSite,renderGoogle,renderWorker} from '../scripts/livekit-preview-config.mjs';
const origin='https://mathboard-livekit-preview.pages.dev';
const endpoint='https://mathboard-rooms-livekit-preview.example.workers.dev';
const prodTemplate=readFileSync(new URL('../room-worker/wrangler.toml',import.meta.url),'utf8');
const production=productionGoogleClient(prodTemplate);
const project=production.split('-')[0]==='1234567890'?'9876543210':'1234567890';
const client=project+'-synthetic-preview.apps.googleusercontent.com';
const make=(site,worker,id=client)=>previewConfig(site,worker,id,production);
const config=make(origin,endpoint);
assert.match(prodTemplate,/^LIVEKIT_ENABLED = "false"$/m);
assert.throws(()=>productionGoogleClient('GOOGLE_CLIENT_ID = ""'));
assert.throws(()=>productionGoogleClient(prodTemplate+'\nGOOGLE_CLIENT_ID = "'+production+'"'));
for(const bad of ['',undefined,null,'test',production,production.split('-')[0]+'-other-client.apps.googleusercontent.com'])assert.throws(()=>previewConfig(origin,endpoint,bad,production));
const template=readFileSync(new URL('../room-worker/wrangler.livekit-preview.toml',import.meta.url),'utf8');
const worker=renderWorker(template,config);
assert.match(worker,/^name = "mathboard-rooms-livekit-preview"$/m);
assert.ok(worker.includes('ALLOWED_ORIGIN = "'+origin+'"'));
assert.match(worker,/^LIVEKIT_ENABLED = "false"$/m);
assert.match(worker,/^keep_vars = false$/m);
assert.match(worker,/new_sqlite_classes = \["Room"\]/);
assert.ok(worker.includes('GOOGLE_CLIENT_ID = "'+client+'"'));
assert.ok(!worker.includes(production));
assert.doesNotMatch(worker,/mathboard\.pp\.ua|LIVEKIT_API_SECRET\s*=/);
assert.throws(()=>renderWorker(template.replace('GOOGLE_CLIENT_ID = ""','GOOGLE_CLIENT_ID = "'+production+'"'),config));
assert.throws(()=>renderWorker(template.replace('LIVEKIT_ENABLED = "false"','LIVEKIT_ENABLED = "true"'),config));
function siteAt(location){
 const window={location:{origin:location},MB_ROOMS_CONFIG:{endpoint:'https://mathboard-rooms.example.workers.dev'}};
 vm.runInNewContext(renderSite(config),{window});
 return window.MB_ROOMS_CONFIG.endpoint;
}
function googleAt(location){
 const window={location:{origin:location},MMCO_GOOGLE_CONFIG:{clientId:production,apiKey:'production-key',classroomEnabled:true,calendarEnabled:true}};
 vm.runInNewContext(renderGoogle(config),{window});
 return JSON.parse(JSON.stringify(window.MMCO_GOOGLE_CONFIG));
}
assert.deepEqual(googleAt(origin),{clientId:client,apiKey:'',projectNumber:project,classroomEnabled:false,calendarEnabled:false});
for(const bad of ['https://mathboard.pp.ua','https://other.mathboard-livekit-preview.pages.dev','https://evil.example','null']){
 assert.deepEqual(googleAt(bad),{clientId:'',apiKey:'',projectNumber:'',classroomEnabled:false,calendarEnabled:false});
}
assert.equal(siteAt(origin),endpoint);
for(const bad of ['https://mathboard.pp.ua','https://other.mathboard-livekit-preview.pages.dev','https://evil.example','null'])assert.equal(siteAt(bad),'');
for(const bad of ['https://mathboard.pp.ua','https://preview.mathboard.pages.dev','https://*.mathboard-livekit-preview.pages.dev',origin+'/',origin+'?a=1','http://mathboard-livekit-preview.pages.dev',origin+':8443','https://mathboard-livekit-preview.pages.dev.evil.example'])assert.throws(()=>make(bad,endpoint));
for(const bad of ['https://mathboard-rooms.example.workers.dev','https://example.com','https://mathboard-rooms-livekit-preview.example.workers.dev.evil.example',endpoint+'/',endpoint+'?x=1'])assert.throws(()=>make(origin,bad));
assert.doesNotThrow(()=>make('https://branch.mathboard-livekit-preview.pages.dev',endpoint));
console.log('PASS isolated preview config, origin guard, production rejection, isolated OAuth and disabled Worker');
