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
// The preview must use an OAuth project distinct from production. Google web
// client IDs are public configuration; reject reuse of the production project.
const googleClientPattern=/^(\d+)-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/;
export function productionGoogleClient(template){
 const matches=[...template.matchAll(/^GOOGLE_CLIENT_ID = "([^"]+)"$/gm)];
 if(matches.length!==1||!googleClientPattern.test(matches[0][1]))throw Error('Cannot verify the production Google OAuth project');
 return matches[0][1];
}
export function previewConfig(origin,worker,googleClientId,productionClientId){
 const allowedOrigin=exactOrigin(origin,sitePattern,'MB_LIVEKIT_PREVIEW_ORIGIN');
 const endpoint=exactOrigin(worker,workerPattern,'MB_LIVEKIT_PREVIEW_WORKER');
 const preview=typeof googleClientId==='string'&&googleClientId.match(googleClientPattern);
 const production=typeof productionClientId==='string'&&productionClientId.match(googleClientPattern);
 if(!preview||!production||preview[1]===production[1])throw Error('MB_LIVEKIT_PREVIEW_GOOGLE_CLIENT_ID must use a separate test Google OAuth project');
 return {allowedOrigin,endpoint,googleClientId,productionClientId,googleProjectNumber:preview[1]};
}
function validated(config){
 return previewConfig(config.allowedOrigin,config.endpoint,config.googleClientId,config.productionClientId);
}
export function renderSite(config){
 const {allowedOrigin,endpoint}=validated(config);
 return '// Generated preview only; no production fallback or secrets.\n'+
  'window.MB_ROOMS_CONFIG = Object.freeze({endpoint:window.location.origin==='+
  JSON.stringify(allowedOrigin)+'?'+JSON.stringify(endpoint)+':""});\n';
}
export function renderGoogle(config){
 const {allowedOrigin,googleClientId,googleProjectNumber}=validated(config);
 const disabled={clientId:'',apiKey:'',projectNumber:'',classroomEnabled:false,calendarEnabled:false};
 const enabled={...disabled,clientId:googleClientId,projectNumber:googleProjectNumber};
 return '// Generated preview only; no production OAuth, Picker key or Workspace grants.\n'+
  'window.MMCO_GOOGLE_CONFIG = Object.freeze(window.location.origin==='+JSON.stringify(allowedOrigin)+'?'+
  JSON.stringify(enabled)+':'+JSON.stringify(disabled)+');\n';
}
export function renderWorker(template,config){
 const {allowedOrigin,googleClientId}=validated(config);
 if(!/^name = "mathboard-rooms-livekit-preview"$/m.test(template)||
    !/^ALLOWED_ORIGIN = ""$/m.test(template)||
    !/^GOOGLE_CLIENT_ID = ""$/m.test(template)||
    !/^LIVEKIT_ENABLED = "false"$/m.test(template)||
    !/^keep_vars = false$/m.test(template))throw Error('Not a disabled isolated preview template');
 return template.replace(/^ALLOWED_ORIGIN = ""$/m,'ALLOWED_ORIGIN = '+JSON.stringify(allowedOrigin))
  .replace(/^GOOGLE_CLIENT_ID = ""$/m,'GOOGLE_CLIENT_ID = '+JSON.stringify(googleClientId));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const production=productionGoogleClient(readFileSync(new URL('../room-worker/wrangler.toml',import.meta.url),'utf8'));
 const config=previewConfig(process.env.MB_LIVEKIT_PREVIEW_ORIGIN,process.env.MB_LIVEKIT_PREVIEW_WORKER,process.env.MB_LIVEKIT_PREVIEW_GOOGLE_CLIENT_ID,production);
 const mode=process.argv[2];
 const template=new URL('../room-worker/wrangler.livekit-preview.toml',import.meta.url);
 if(mode==='--site'){
  const site=renderSite(config),google=renderGoogle(config);
  writeFileSync(new URL('../public/rooms-config.js',import.meta.url),site);
  writeFileSync(new URL('../public/google-config.js',import.meta.url),google);
 }
 else if(mode==='--worker')writeFileSync(new URL('../room-worker/wrangler.livekit-preview.generated.toml',import.meta.url),renderWorker(readFileSync(template,'utf8'),config));
 else throw Error('Specify --site or --worker');
 console.log('Isolated LiveKit preview configuration generated; no deployment performed.');
}
