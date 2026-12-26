// Direct calls of two people: who learns what, and when the call moves to LiveKit. No network.
import assert from 'node:assert/strict';
import {videoAction,closeVideo,callPolicy,admit} from './livekit.mjs';
const asked=[],original=globalThis.fetch;let down=false;
globalThis.fetch=async url=>{asked.push(String(url).split('/').at(-1));return down?Response.json({},{status:503}):Response.json({})};
const env={ALLOWED_ORIGIN:'https://mathboard.pp.ua',LIVEKIT_MODE:'cloud',LIVEKIT_ENABLED:'true',LIVEKIT_URL:'wss://fixture.livekit.cloud',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'synthetic-only-01234567890123456789'};
const people=['owner','one','two'],make=()=>({members:people.map((id,i)=>({id,role:i?'viewer':'owner',label:i?'Учасник '+i:'Власник'}))});
let room=make(),now=1e12;
const act=async(who,action,d={},expect=200)=>{
 const r=await videoAction({put:async()=>{}},room,room.members.find(m=>m.id===who),action,{generation:room.video?.name,...d},env,now);
 const out=await r.json();assert.equal(r.status,expect,who+' '+action+' '+JSON.stringify(out));return out;
};
const direct=(who,op,d,expect)=>act(who,'video-direct',{op,...d},expect),sdp='v=0\r\n';
const begin=async()=>{
 await act('owner','video-start',{direct:true});await act('owner','video-admit',{id:'one',allowed:true});
 return [(await direct('owner','join')).attempt,(await direct('one','join')).attempt];
};
// Older pages do not ask for a direct call and get LiveKit as before.
await act('owner','video-start');assert.deepEqual(asked.splice(0),['CreateRoom']);assert.equal((await act('owner','video-state')).direct,false);
await closeVideo({put:async()=>{}},room,env);assert.deepEqual(asked.splice(0),['DeleteRoom']);

// A direct call starts even when LiveKit refuses everything.
down=true;let [a,b]=await begin();
await direct('two','join',{},403);await direct('one','offer',{attempt:'x',to:a,id:'1',sdp},409);
await direct('one','offer',{attempt:b,to:a,id:'1',sdp:'x'},400);await direct('one','offer',{attempt:b,to:a,id:'1',sdp:'v=0\r\n'+'a'.repeat(30001)},400);
await direct('one','offer',{attempt:b,to:a,id:'1',sdp});
const seen=(await act('owner','video-state',{attempt:a})).people;
assert.equal(seen.length,1);assert.deepEqual(seen[0].offer,{id:'1',sdp});assert.equal(seen[0].owner,false);
assert.equal((await act('one','video-state',{attempt:b})).people[0].owner,true);
// An offer for an earlier entry, or without an entry, is not handed out. Those outside of the call see nobody.
assert.equal((await act('owner','video-state')).people[0].offer.id,'1');
assert.equal((await act('two','video-state')).people,undefined);
const a2=(await direct('owner','join')).attempt;
assert.equal((await act('owner','video-state',{attempt:a2})).people[0].offer,undefined);
assert.equal((await act('owner','video-state',{attempt:a})).replaced,true);
// The other one is silent: probably gone, so nobody is sent to LiveKit alone.
now+=16000;assert.deepEqual(await direct('owner','relay',{attempt:a2}),{relay:false});
now+=20000;assert.deepEqual((await act('owner','video-state',{attempt:a2})).people,[]);
await act('owner','video-stop');assert.equal(room.video,undefined);assert.deepEqual(asked.splice(0),[]);down=false;

// Both are there and cannot connect. LiveKit gets a room only when somebody asks for a pass.
[a,b]=await begin();assert.deepEqual(await direct('one','relay',{attempt:b}),{relay:true});
assert.equal((await act('owner','video-state',{attempt:a})).direct,false);assert.deepEqual(await direct('owner','join'),{relay:true});
assert.deepEqual(asked,[]);await act('owner','video-token');await act('one','video-token');assert.deepEqual(asked.splice(0),['CreateRoom']);
assert.ok(!JSON.stringify(room.video).includes('v=0'),'addresses are erased');
await act('owner','video-stop');assert.ok(asked.splice(0).includes('DeleteRoom'));

// A third person, and a page of an older version.
await begin();await act('owner','video-admit',{id:'two',allowed:true});assert.equal((await act('owner','video-state')).direct,true);
assert.deepEqual(await direct('two','join'),{relay:true});await act('owner','video-stop');
await begin();await act('one','video-token');assert.equal((await act('owner','video-state')).direct,false);
// Leaving and removal.
await act('owner','video-stop');[a,b]=await begin();await direct('one','leave',{attempt:b});assert.deepEqual((await act('owner','video-state',{attempt:a})).people,[]);
await direct('one','join');await act('owner','video-admit',{id:'one',allowed:false});assert.deepEqual((await act('owner','video-state',{attempt:a})).people,[]);
await direct('one','join',{},403);
await act('owner','video-stop');asked.splice(0);

// The start names whom it lets in. The owner, unknown and waiting people cannot be named, and nobody else gets in.
room=make();room.members.push({id:'gate',role:'pending',label:'Учасник 3'});
const policy=who=>callPolicy(room,room.members.find(m=>m.id===who));
assert.deepEqual(policy('one'),{call:null});assert.deepEqual(policy('owner'),{callAsks:[]});
await act('owner','video-start',{direct:true,admit:['one','gate','nobody',7]});
assert.deepEqual(Object.keys(room.video.members).sort(),['one','owner']);
assert.deepEqual(policy('one').call,{id:room.video.name,allowed:true,asked:false});assert.equal(policy('two').call.allowed,false);
// A later guest knocks. Asking alone opens nothing, a refusal clears it, and only the teacher decides.
await direct('two','join',{},403);assert.equal((await act('two','video-ask')).asked,true);
await direct('two','join',{},403);await act('two','video-token',{},403);await act('two','video-admit',{id:'two',allowed:true},403);
assert.deepEqual(policy('owner').callAsks.map(x=>x.id),['two']);assert.ok(!('callAsks' in policy('one')));
await act('owner','video-admit',{id:'two',allowed:false});assert.equal((await act('two','video-state')).asked,false);assert.deepEqual(policy('owner').callAsks,[]);
await act('two','video-ask');await act('owner','video-admit',{id:'two',allowed:true});assert.equal(policy('two').call.allowed,true);assert.deepEqual(policy('owner').callAsks,[]);
await act('two','video-ask',{generation:'old'},409);await act('owner','video-ask',{},409);
// Entering again keeps the identity, so nobody appears twice.
const kept=room.video.members.one.identity;admit(room.video,{id:'one'});assert.equal(room.video.members.one.identity,kept);
// The teacher is told why a call is not direct. Text of another kind is not kept.
[a,b]=[(await direct('owner','join')).attempt,(await direct('one','join')).attempt];
await direct('one','relay',{attempt:b,why:'host,srflx / host 10.0.0.1'});assert.equal((await act('owner','video-state')).relayWhy,'network');
await act('owner','video-stop');assert.equal(policy('one').call,null);
await act('owner','video-start',{direct:true,admit:['one']});[a,b]=[(await direct('owner','join')).attempt,(await direct('one','join')).attempt];
await direct('one','relay',{attempt:b,why:'host,srflx / host'});assert.equal((await act('owner','video-state')).relayWhy,'network:host,srflx / host');
globalThis.fetch=original;
console.log('PASS direct calls: exchange, privacy of offers, silence, LiveKit on demand, groups, older pages, invitations and knocking');
