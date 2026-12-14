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
console.log('Room invite QR reference checks passed');
