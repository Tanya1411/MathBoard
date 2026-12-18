import assert from 'node:assert/strict';
import {beginRoomRealtime,admitRoomRealtime,connectRoomRealtime,publishRoomRealtime,confirmRoomPublication,subscribeRoomRealtime,answerRoomRealtime,stopRoomRealtime} from './realtime-room.mjs';
const owner={id:'owner',role:'owner'},guest={id:'guest',role:'viewer'},pending={id:'waiting',role:'pending'};
const room={members:[owner,guest,pending]};let saved;const storage={put:async(key,val)=>{assert.equal(key,'room');saved=structuredClone(val)}};
let n=0,failClose=false,failPublish=false;const calls=[];
const api={
 createSession:async()=>{assert.equal(saved.realtime.uncertain,true);return 'session'+(++n)},
 publish:async(session,description,tracks)=>{if(failPublish)throw Error('lost reply');return {sessionDescription:{type:'answer',sdp:'fixture'},tracks:tracks.map(t=>({...t,confirmed:true}))}},
 subscribe:async(session,tracks)=>{assert.equal(tracks[0].sessionId,'session1');return {sessionDescription:{type:'offer',sdp:'fixture'},tracks:[{mid:'9',confirmed:true}]}},
 answer:async()=>{},
 forceClose:async(session,mids)=>{assert.equal(saved.realtime.stopping,true);calls.push({session,mids});return {closed:failClose?[]:mids,pending:failClose?mids:[]}}
};
await assert.rejects(beginRoomRealtime(storage,room,guest),/Owner/);
const g=await beginRoomRealtime(storage,room,owner);
await assert.rejects(admitRoomRealtime(storage,room,owner,g,pending.id),/Eligible/);
await assert.rejects(connectRoomRealtime(storage,room,guest,g,api),/Admission/);
await admitRoomRealtime(storage,room,owner,g,guest.id);
await connectRoomRealtime(storage,room,owner,g,api);await connectRoomRealtime(storage,room,guest,g,api);
await publishRoomRealtime(storage,room,owner,g,{},[{kind:'video',mid:'0'}],api);
await assert.rejects(subscribeRoomRealtime(storage,room,guest,g,owner.id,'video',api),/pending/);
await confirmRoomPublication(storage,room,owner,g);
await subscribeRoomRealtime(storage,room,guest,g,owner.id,'video',api);
await assert.rejects(confirmRoomPublication(storage,room,guest,g),/acknowledgement/);
await answerRoomRealtime(storage,room,guest,g,{},api);
await assert.rejects(subscribeRoomRealtime(storage,room,guest,g,owner.id,'video',api),/Duplicate/);
failClose=true;
assert.equal(await stopRoomRealtime(storage,room,owner,g,api,guest.id),false);
assert.equal(room.realtime.stopping,true);
await assert.rejects(connectRoomRealtime(storage,room,guest,g,api),/Inactive/);
assert.equal(room.realtime.allocations.length,2);
await assert.rejects(beginRoomRealtime(storage,room,owner),/Previous/);
failClose=false;
assert.equal(await stopRoomRealtime(storage,room,owner,g,api),true);
assert.equal(room.realtime,undefined);
assert.ok(calls.some(c=>c.session==='session1'&&c.mids.includes('0')));
assert.ok(calls.some(c=>c.session==='session2'&&c.mids.includes('9')));
const g2=await beginRoomRealtime(storage,room,owner);assert.notEqual(g,g2);
await connectRoomRealtime(storage,room,owner,g2,api);
failPublish=true;
await assert.rejects(publishRoomRealtime(storage,room,owner,g2,{},[{kind:'audio',mid:'1'}],api),/unconfirmed/);
assert.equal(room.realtime.uncertain,true);assert.equal(room.realtime.stopping,true);
assert.equal(await stopRoomRealtime(storage,room,owner,g2,api),false);
await assert.rejects(beginRoomRealtime(storage,room,owner),/Previous/);
console.log('PASS Realtime room orchestration: admission, pending negotiation, receiver and publisher closure, retry, uncertain failure latch');
