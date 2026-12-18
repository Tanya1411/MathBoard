// Isolated Realtime preview build configuration. This does not activate SFU.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {productionGoogleClient} from './livekit-preview-config.mjs';
const sitePattern=/^mathboard-realtime-preview\.pages\.dev$|^mathboard-realtime-preview\.[a-z0-9-]+\.workers\.dev$/;
const workerPattern=/^mathboard-rooms-realtime-preview\.[a-z0-9-]+\.workers\.dev$/;
const oauthPattern=/^(\d+)-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/;
function exact(value,pattern,name){
 let url;try{url=new URL(value)}catch{throw Error(name+' requires exact HTTPS origin')}
 if(url.protocol!=='https:'||url.origin!==value||url.port||!pattern.test(url.hostname))throw Error(name+' must be isolated preview origin');
 return url.origin;
}
export function realtimePreviewConfig(origin,worker,googleClientId,productionClientId){
 const allowedOrigin=exact(origin,sitePattern,'Preview site'),endpoint=exact(worker,workerPattern,'Preview Worker');
 const test=typeof googleClientId==='string'&&googleClientId.match(oauthPattern),production=typeof productionClientId==='string'&&productionClientId.match(oauthPattern);
 if(!test||!production||test[1]===production[1])throw Error('Separate test Google project required');
 return {allowedOrigin,endpoint,googleClientId,productionClientId,projectNumber:test[1]};
}
const validate=c=>realtimePreviewConfig(c.allowedOrigin,c.endpoint,c.googleClientId,c.productionClientId);
export function renderRealtimeSite(config){
 const {allowedOrigin,endpoint}=validate(config);
 return '// Isolated test config, video remains disabled.\nwindow.MB_ROOMS_CONFIG = Object.freeze({endpoint:window.location.origin==='+JSON.stringify(allowedOrigin)+'?'+JSON.stringify(endpoint)+':""});\n';
}
export function renderRealtimeGoogle(config){
 const {allowedOrigin,googleClientId,projectNumber}=validate(config),disabled={clientId:'',apiKey:'',projectNumber:'',classroomEnabled:false,calendarEnabled:false};
 return '// No production Google project or Workspace grants.\nwindow.MMCO_GOOGLE_CONFIG = Object.freeze(window.location.origin==='+JSON.stringify(allowedOrigin)+'?'+JSON.stringify({...disabled,clientId:googleClientId,projectNumber})+':'+JSON.stringify(disabled)+');\n';
}
export function renderRealtimeWorker(template,config){
 const {allowedOrigin,googleClientId}=validate(config);
 if(!/^name = "mathboard-rooms-realtime-preview"$/m.test(template)||!/^keep_vars = false$/m.test(template)||!/^REALTIME_MODE = "disabled"$/m.test(template)||!/^LIVEKIT_ENABLED = "false"$/m.test(template)||!/^ALLOWED_ORIGIN = ""$/m.test(template)||!/^GOOGLE_CLIENT_ID = ""$/m.test(template))throw Error('Expected disabled preview template');
 return template.replace(/^ALLOWED_ORIGIN = ""$/m,'ALLOWED_ORIGIN = '+JSON.stringify(allowedOrigin)).replace(/^GOOGLE_CLIENT_ID = ""$/m,'GOOGLE_CLIENT_ID = '+JSON.stringify(googleClientId));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const prod=productionGoogleClient(readFileSync(new URL('../room-worker/wrangler.toml',import.meta.url),'utf8'));
 const config=realtimePreviewConfig(process.env.MB_REALTIME_PREVIEW_ORIGIN,process.env.MB_REALTIME_PREVIEW_WORKER,process.env.MB_REALTIME_PREVIEW_GOOGLE_CLIENT_ID,prod);
 if(process.argv[2]==='--site'){
  writeFileSync(new URL('../public/rooms-config.js',import.meta.url),renderRealtimeSite(config));
  writeFileSync(new URL('../public/google-config.js',import.meta.url),renderRealtimeGoogle(config));
 }else if(process.argv[2]==='--worker'){
  const template=readFileSync(new URL('../room-worker/wrangler.realtime-preview.toml',import.meta.url),'utf8');
  writeFileSync(new URL('../room-worker/wrangler.realtime-preview.generated.toml',import.meta.url),renderRealtimeWorker(template,config));
 }else throw Error('Specify --site or --worker');
 console.log('Isolated Realtime preview generated; SFU DISABLED, no deployment performed.');
}
