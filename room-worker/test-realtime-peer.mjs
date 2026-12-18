import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const calls=[],tracks=[];let captures=0;let pc;
class FakePeer{
 constructor(){pc=this;this.iceGatheringState='complete';this.connectionState='new';this.n=0;}
 addTransceiver(){return {mid:String(this.n++),sender:{replaceTrack:async()=>{}}}}
 async createOffer(){return {type:'offer',sdp:'v=0\r\n'}}
 async createAnswer(){return {type:'answer',sdp:'v=0\r\n'}}
 async setLocalDescription(d){this.localDescription=d}
 async setRemoteDescription(){}
 close(){this.closed=true}
}
const window={};vm.runInNewContext(readFileSync(new URL('../public/realtime-peer.js',import.meta.url),'utf8'),{window,location:{hostname:'127.0.0.1'},setTimeout,clearTimeout});
const capture=async c=>{captures++;const t={kind:c.video?'video':'audio',stopped:false,stop(){this.stopped=true;}};tracks.push(t);return {getTracks:()=>[t]}};
const request=async(action,fields)=>{calls.push({action,fields});switch(action){
 case 'realtime-publish':return {sessionDescription:{type:'answer',sdp:'fixture'}};
 case 'realtime-subscribe':return {sessionDescription:{type:'offer',sdp:'fixture'},mid:'9'};
 default:return {};
}};
const peer=window.mbRealtimePeer.create({request,generation:'fixture',Peer:FakePeer,capture});
await peer.join();assert.equal(captures,0);assert.equal(peer.state,'connected');
await peer.toggle('video');assert.equal(peer.camera,true);assert.equal(captures,1);
await peer.toggle('video');assert.equal(peer.camera,false);assert.equal(tracks[0].stopped,true);
await peer.toggle('video');assert.equal(peer.camera,true);assert.equal(captures,2);assert.equal(calls.filter(x=>x.action==='realtime-publish').length,1);
await peer.toggle('audio');assert.equal(peer.mic,true);
await peer.sync([{id:'teacher',kind:'video'}]);await peer.sync([{id:'teacher',kind:'video'}]);assert.equal(calls.filter(x=>x.action==='realtime-subscribe').length,1);
await peer.disconnect();assert.equal(peer.state,'disconnected');assert.equal(pc.closed,true);assert.ok(tracks.every(t=>t.stopped));
assert.equal(calls.at(-1).action,'realtime-disconnect');
let release;const slow=window.mbRealtimePeer.create({request,generation:'fixture2',Peer:FakePeer,capture:()=>new Promise(r=>{release=r})});
await slow.join();const task=slow.toggle('video');await Promise.resolve();await slow.disconnect();const late=await capture({video:true});release(late);await assert.rejects(task);assert.equal(late.getTracks()[0].stopped,true);
console.log('PASS Realtime browser peer: explicit capture, mute, replacement, subscription deduplication, close and delayed permission cleanup');
