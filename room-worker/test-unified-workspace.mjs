import assert from 'node:assert/strict';
import {driveAccount} from './drive.mjs';
const subject='a'.repeat(64),env={GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-encryption-key-32-characters-long'};
const data=new Map(),storage={get:async k=>data.get(k),put:async(k,v)=>data.set(k,structuredClone(v))};
const drive='https://www.googleapis.com/auth/drive.file',classroom='https://www.googleapis.com/auth/classroom.courses.readonly',coursework='https://www.googleapis.com/auth/classroom.coursework.students',calendar='https://www.googleapis.com/auth/calendar.events.owned';
const store=(scope,refresh_token)=>driveAccount(storage,env,'drive-unified-store',{subject,grant:{access_token:'fixture-access',refresh_token,scope,expires_in:3600}});
const renew=()=>driveAccount(storage,env,'drive-access',{subject});
const original=globalThis.fetch;
try{
 const partial=await store(drive+' '+classroom,'fixture-refresh');assert.equal(partial.status,200);assert.deepEqual((await partial.json()).scopes,[drive,classroom]);
 assert.equal(JSON.stringify(data.get('drive-grant')).includes('fixture-refresh'),false);
 globalThis.fetch=async(url,opts)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(opts.body.get('refresh_token'),'fixture-refresh');return Response.json({access_token:'renewed',expires_in:3600});};
 assert.deepEqual((await(await renew()).json()).scopes,[drive,classroom]);
 const upgraded=await store([drive,classroom,coursework,calendar].join(' '),'fixture-refresh');assert.equal(upgraded.status,200);assert.deepEqual((await(await renew()).json()).scopes,[drive,classroom,coursework,calendar]);
 globalThis.fetch=async()=>Response.json({access_token:'reduced',expires_in:3600,scope:drive});assert.deepEqual((await(await renew()).json()).scopes,[drive]);
 globalThis.fetch=async()=>Response.json({access_token:'later',expires_in:3600});assert.deepEqual((await(await renew()).json()).scopes,[drive]);
 assert.equal((await store(classroom,'other')).status,400);
 console.log('PASS: optional Google scopes, encrypted refresh storage, renewal and reduced permissions');
}finally{globalThis.fetch=original;}
