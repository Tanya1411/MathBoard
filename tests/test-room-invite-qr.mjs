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
