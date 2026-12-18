import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Deliberately require a dedicated Pages project (or equally named Worker),
// not the production site or an existing branch of the production Pages project.
const sitePattern=/^(?:[a-z0-9-]+\.)?mathboard-livekit-preview\.pages\.dev$|^mathboard-livekit-preview\.[a-z0-9-]+\.workers\.dev$/;
const workerPattern=/^mathboard-rooms-livekit-preview\.[a-z0-9-]+\.workers\.dev$/;
function exactOrigin(value,pattern,name){
 let u;try{u=new URL(value)}catch{throw Error(name+' must be an exact HTTPS origin');}
 if(u.protocol!=='https:'||u.port||u.origin!==value||!pattern.test(u.hostname))throw Error(name+' must use the dedicated LiveKit preview host (no path, query, port or wildcard)');
 return u.origin;
}
export function previewConfig(origin,worker){
 const allowedOrigin=exactOrigin(origin,sitePattern,'MB_LIVEKIT_PREVIEW_ORIGIN');
 const endpoint=exactOrigin(worker,workerPattern,'MB_LIVEKIT_PREVIEW_WORKER');
 return {allowedOrigin,endpoint};
}
export function renderSite(config){
 const {allowedOrigin,endpoint}=previewConfig(config.allowedOrigin,config.endpoint);
 return '// Generated preview only; no production fallback or secrets.\n'+
  'window.MB_ROOMS_CONFIG = Object.freeze({endpoint:window.location.origin==='+
  JSON.stringify(allowedOrigin)+'?'+JSON.stringify(endpoint)+':""});\n';
}
export function renderWorker(template,config){
 const {allowedOrigin}=previewConfig(config.allowedOrigin,config.endpoint);
 if(!/^name = "mathboard-rooms-livekit-preview"$/m.test(template)||
    !/^ALLOWED_ORIGIN = ""$/m.test(template)||
    !/^LIVEKIT_ENABLED = "false"$/m.test(template)||
    !/^keep_vars = false$/m.test(template))throw Error('Not a disabled isolated preview template');
 return template.replace(/^ALLOWED_ORIGIN = ""$/m,'ALLOWED_ORIGIN = '+JSON.stringify(allowedOrigin));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const config=previewConfig(process.env.MB_LIVEKIT_PREVIEW_ORIGIN,process.env.MB_LIVEKIT_PREVIEW_WORKER);
 const mode=process.argv[2];
 const template=new URL('../room-worker/wrangler.livekit-preview.toml',import.meta.url);
 if(mode==='--site')writeFileSync(new URL('../public/rooms-config.js',import.meta.url),renderSite(config));
 else if(mode==='--worker')writeFileSync(new URL('../room-worker/wrangler.livekit-preview.generated.toml',import.meta.url),renderWorker(readFileSync(template,'utf8'),config));
 else throw Error('Specify --site or --worker');
 console.log('Isolated LiveKit preview configuration generated; no deployment performed.');
}
