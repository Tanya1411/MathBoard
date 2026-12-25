// Read-only release check. No tokens, Google data, or writes.
import {pathToFileURL} from 'node:url';
const defaultEndpoint='https://mathboard-rooms.tanyushka-solod.workers.dev';
const defaultOrigin='https://mathboard.pp.ua';
function httpsOrigin(value){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Use an HTTPS origin without a path.');
 return url.origin;
}
export async function probePermanentBoards({endpoint=defaultEndpoint,origin=defaultOrigin,fetcher=fetch}={}){
 const url=httpsOrigin(endpoint)+'/api/rooms',allowed=httpsOrigin(origin);
 const options={redirect:'error',signal:AbortSignal.timeout(10000)};
 const preflight=await fetcher(url,{...options,method:'OPTIONS',headers:{Origin:allowed,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-requested-with'}});
 if(preflight.status!==204||preflight.headers.get('Access-Control-Allow-Origin')!==allowed)throw Error('CORS preflight failed: '+preflight.status);
 const response=await fetcher(url,{...options,method:'POST',headers:{Origin:allowed,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify({action:'share-list'})});
 if(response.headers.get('Access-Control-Allow-Origin')!==allowed)throw Error('Missing CORS header on publication response.');
 if(response.status===503)throw Error('Permanent board service is not configured (503). Check existing Worker configuration and secrets.');
 if(response.status!==401)throw Error('Expected 401 from unauthenticated share-list; received '+response.status+'. Check Worker version.');
 const body=await response.json();
 if(body.error!=='Teacher sign-in required')throw Error('Unexpected publication response.');
 // Whether Telegram accepts the saved bot token. The answer names the bot, never its token.
 const reminders=await fetcher(url,{...options,method:'POST',headers:{Origin:allowed,'Content-Type':'application/json'},body:JSON.stringify({action:'remind-read'})});
 const {bot}=reminders.ok?await reminders.json():{};
 // The address for Telegram exists and refuses a caller without the secret. The Worker's own errors have a text, this one is empty.
 const hook=await fetcher(httpsOrigin(endpoint)+'/api/telegram',{...options,method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 if(hook.status!==403||await hook.text())throw Error('Unexpected response of the Telegram address: '+hook.status);
 const denied=await fetcher(url,{...options,method:'POST',headers:{Origin:'https://mathboard-readiness.invalid','Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify({action:'share-list'})});
 if(denied.status!==403||denied.headers.has('Access-Control-Allow-Origin'))throw Error('Unexpected response for an unapproved origin.');
 return {endpoint:httpsOrigin(endpoint),origin:allowed,publicationRoute:true,cors:true,unauthenticatedAccessDenied:true,telegramBot:bot?.name||bot?.problem||'not deployed'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await probePermanentBoards({endpoint:process.argv[2],origin:process.argv[3]}),null,2));}
 catch(error){console.error('FAIL: '+error.message);process.exitCode=1;}
}
