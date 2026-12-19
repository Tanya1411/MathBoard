import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
const start=src.indexOf('function qrInviteMatrix('),end=src.indexOf('function showInviteQR(',start);
assert(start>=0&&end>start);
const qr=vm.runInNewContext(src.slice(start,end)+'\nqrInviteMatrix');
const matrix=qr('https://mathboard.pp.ua/board#mbcode=K7M4X9P2R6T8');
assert.equal(matrix.length,41);
let hash=2166136261;for(const row of matrix){assert.equal(row.length,41);for(const b of row)hash=Math.imul(hash^b,16777619)>>>0;}
// Reference: QR version 6-L, byte mode, mask 0, no quiet zone.
assert.equal(hash,0x64b0f77f);
assert.throws(()=>qr('a'.repeat(135)));
// Reference for a short invite, independently generated with ReportLab, 6-L, byte mode, mask 0.
const roomURL=vm.runInNewContext(src.slice(src.indexOf('function joinURL('),src.indexOf('const roomCodeKey='))+'\njoinURL',
 {URL,location:{origin:'https://mathboard.pp.ua'}});
const url=roomURL('K7M4X9P2R6T8');
assert.equal(url,'https://mathboard.pp.ua/#K7M4X9P2R6T8');
let shortHash=2166136261;
for(const row of qr(url))for(const b of row)shortHash=Math.imul(shortHash^b,16777619)>>>0;
assert.equal(shortHash,0xe2514733);
const timeLeft=vm.runInNewContext(src.slice(src.indexOf('function inviteTimeLeft('),src.indexOf('function displayInviteTime('))+'\ninviteTimeLeft');
for(const [ms,label] of [[1200000,'20 хв 00 с'],[60001,'1 хв 01 с'],[60000,'1 хв 00 с'],[59000,'59 с'],[5,'1 с'],[0,'0 с'],[-1,'0 с']]){
 assert.equal(timeLeft(ms),label);
}
console.log('PASS short and legacy invite QR references, countdown boundaries');

// Sleeping, closed or guest tabs must never keep creating new invites.
let now=1000,issued=0,serial=0;
const timers=new Map(),events={};
const ctx=vm.createContext({
 session:{role:'owner',room:'room',token:'test',invite:'invite',expires:2000000},dialog:{open:true},roomScreen:'active',busy:false,
 endpoint:()=> 'example',valid:Boolean,normalizeCode:String,sessionStorage:{getItem:()=>'[]',setItem:()=>{}},
 call:async action=>{assert.equal(action,'code-create');issued++;return {code:'TEST'+issued,revoke:'test',expires:now+60000}},
 Date:class extends Date{static now(){return now}},
 document:{hidden:false,addEventListener:(name,fn)=>events[name]=fn},
 window:{addEventListener:(name,fn)=>events[name]=fn},clearInviteQR(){},renderRoomInvite(){},
 setTimeout:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial},clearTimeout:id=>timers.delete(id),
 q:()=>({dataset:{},toggleAttribute(){},setAttribute(){},removeAttribute(){}})
});
vm.runInContext(src.slice(src.indexOf('const roomCodeKey='),src.indexOf('async function copyRoomInvite')),ctx);
const flush=()=>new Promise(r=>setImmediate(r));
ctx.autoRoomInvite();ctx.autoRoomInvite();await flush();assert.equal(issued,1);assert.equal(timers.size,1);
ctx.document.hidden=true;events.visibilitychange();assert.equal(timers.size,0);
now+=90000;events.online();assert.equal(issued,1);
ctx.document.hidden=false;events.visibilitychange();events.pageshow({persisted:true});await flush();
assert.equal(issued,2);assert.equal(timers.size,1);
ctx.dialog.open=false;ctx.resetAutoRoomInvite();now+=90000;events.visibilitychange();await flush();
assert.equal(issued,2);assert.equal(timers.size,0);
ctx.session.role='viewer';ctx.dialog.open=true;ctx.autoRoomInvite();assert.equal(issued,2);assert.equal(timers.size,0);
console.log('PASS one owner renewal on wake; no renewal in hidden or closed views or for guests');
