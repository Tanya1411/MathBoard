// Only used in the disposable build directory for this one branch.
// Replace both static integration settings there, never in the Git checkout.
import {writeFileSync} from 'node:fs';
import {previewOrigin} from '../room-worker/board-preview.mjs';

export function buildPreview(branch,dir){
 if(branch!=='test/livekit-cloud-build')return false;
 const alias=JSON.stringify(previewOrigin);
 // Commit-specific URLs must not fall back to either the live API or Google.
 writeFileSync(new URL('rooms-config.js',dir),
  'window.MB_ROOMS_CONFIG=Object.freeze({endpoint:location.origin==='+alias+'?location.origin:""});\n');
 writeFileSync(new URL('google-config.js',dir),
  'window.MMCO_GOOGLE_CONFIG=Object.freeze({clientId:"",projectNumber:"",apiKey:"",classroomEnabled:false,calendarEnabled:false});\n');
 return true;
}
