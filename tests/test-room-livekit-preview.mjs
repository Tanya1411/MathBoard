import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {previewConfig,renderSite,renderWorker} from '../scripts/livekit-preview-config.mjs';
const origin='https://mathboard-livekit-preview.pages.dev';
const endpoint='https://mathboard-rooms-livekit-preview.example.workers.dev';
const config=previewConfig(origin,endpoint);
const template=readFileSync(new URL('../room-worker/wrangler.livekit-preview.toml',import.meta.url),'utf8');
const worker=renderWorker(template,config);
assert.match(worker,/^name = "mathboard-rooms-livekit-preview"$/m);
assert.ok(worker.includes('ALLOWED_ORIGIN = "'+origin+'"'));
assert.match(worker,/^LIVEKIT_ENABLED = "false"$/m);
assert.match(worker,/^keep_vars = false$/m);
assert.match(worker,/new_sqlite_classes = \["Room"\]/);
assert.doesNotMatch(worker,/mathboard\.pp\.ua|GOOGLE_CLIENT_ID\s*=|LIVEKIT_API_SECRET\s*=/);
assert.throws(()=>renderWorker(template.replace('LIVEKIT_ENABLED = "false"','LIVEKIT_ENABLED = "true"'),config));
function siteAt(location){
 const window={location:{origin:location},MB_ROOMS_CONFIG:{endpoint:'https://mathboard-rooms.example.workers.dev'}};
 vm.runInNewContext(renderSite(config),{window});
 return window.MB_ROOMS_CONFIG.endpoint;
}
assert.equal(siteAt(origin),endpoint);
for(const bad of ['https://mathboard.pp.ua','https://other.mathboard-livekit-preview.pages.dev','https://evil.example','null'])assert.equal(siteAt(bad),'');
for(const bad of ['https://mathboard.pp.ua','https://preview.mathboard.pages.dev','https://*.mathboard-livekit-preview.pages.dev',origin+'/',origin+'?a=1','http://mathboard-livekit-preview.pages.dev',origin+':8443','https://mathboard-livekit-preview.pages.dev.evil.example'])assert.throws(()=>previewConfig(bad,endpoint));
for(const bad of ['https://mathboard-rooms.example.workers.dev','https://example.com','https://mathboard-rooms-livekit-preview.example.workers.dev.evil.example',endpoint+'/',endpoint+'?x=1'])assert.throws(()=>previewConfig(origin,bad));
assert.doesNotThrow(()=>previewConfig('https://branch.mathboard-livekit-preview.pages.dev',endpoint));
console.log('PASS isolated preview config, origin guard, production rejection and disabled Worker');
