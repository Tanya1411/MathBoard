import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
new vm.Script(src);
const start=src.indexOf('function reviewAltitude('),end=src.indexOf('function compareReviewedWork(',start);
assert.ok(start>=0&&end>start);
const reviewAltitude=vm.runInNewContext('('+src.slice(start,end).trim()+')');
const tri={"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},ref={"id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}],"vertex":2,"ids":[1]};
for(const [name,page,want] of [["correct external foot",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":10},"b":{"x":-5,"y":0}}],[]],["median",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":10},"b":{"x":5,"y":0}}],["Висота не перпендикулярна до сторони","Висоту переплутано з медіаною"]],["off base",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":10},"b":{"x":-5,"y":2}}],["Основа висоти не належить прямій сторони"]],["no candidate",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]}],null],["multiple candidates",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":10},"b":{"x":-5,"y":0}},{"type":"line","_id":3,"a":{"x":-5,"y":10},"b":{"x":5,"y":0}}],null],["changed triangle",[{"type":"tri","_id":1,"vertices":[{"x":1,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":10},"b":{"x":-5,"y":0}}],null],["reverse endpoint",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":0},"b":{"x":-5,"y":10}}],[]],["hidden line",[{"type":"tri","_id":1,"vertices":[{"x":0,"y":0},{"x":10,"y":0},{"x":-5,"y":10}]},{"type":"line","_id":2,"a":{"x":-5,"y":10},"b":{"x":-5,"y":0},"hidden":true}],null]]) assert.equal(JSON.stringify(reviewAltitude(page,ref).tags),JSON.stringify(want),name);
console.log('8 altitude cases and rooms.js syntax passed');

const cstart=src.indexOf('function compareReviewedWork('),cend=src.indexOf('// Lesson review is local',cstart);
const compare=vm.runInNewContext('('+src.slice(cstart,cend).trim()+')');
for(const [a,b,c] of [[{"submittedAt":100,"tags":["a","b"]},{"state":"ready","confirmed":true,"submittedAt":200,"tags":["b","c"]},{"fixed":["a"],"remaining":["b"],"newErrors":["c"]}],[{"submittedAt":100,"tags":["a"]},{"state":"ready","confirmed":true,"submittedAt":200,"tags":[]},{"fixed":["a"],"remaining":[],"newErrors":[]}],[{"submittedAt":100,"tags":["a"]},{"state":"ready","confirmed":true,"submittedAt":100,"tags":[]},null],[{"submittedAt":100,"tags":["a"]},{"state":"ready","confirmed":false,"submittedAt":200,"tags":[]},null],[null,{"state":"ready","confirmed":true,"submittedAt":200,"tags":[]},null]]) assert.equal(JSON.stringify(compare(a,b)),JSON.stringify(c));
console.log('5 repeat-review cases passed');
