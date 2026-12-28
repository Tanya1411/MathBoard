// A pupil's copy of a lesson holds nothing that only the teacher sees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('public/google-drive.js','utf8'),ctx=vm.createContext({});
vm.runInContext(src.slice(src.indexOf('function studentIndices('),src.indexOf('async function exportStudent(')),ctx);
const text=(id,more={})=>({_id:id,type:'text',text:'t'+id,...more});
const lesson={pi:0,pages:[[text(1),text(2,{text:'SECRET',teacherOnly:'k'}),{_id:3,type:'img',iid:'i3',teacherOnly:'k'},{_id:4,type:'pt',pl:{$id:2}},{_id:5,type:'pt',refs:[{$id:4}]},
 {_id:6,type:'eraser',keepInkIds:[1,2]},{_id:7,type:'eraser',keepInkIds:[2]}],[text(8)]],imgs:{i3:'SECRET-PHOTO'}};
const raw=JSON.stringify(lesson),copy=ctx.studentPacket(raw,'1-2',()=>{});
assert(!/SECRET|teacherOnly/.test(copy.raw));
assert.deepEqual(JSON.parse(copy.raw).pages,[[text(1),{_id:6,type:'eraser',keepInkIds:[1]},{_id:7,type:'eraser'}],[text(8)]]);
assert.equal(copy.objects,4);assert.equal(JSON.stringify(lesson),raw);
const plain=JSON.stringify({pi:0,pages:[[text(1)]],imgs:{}});assert.equal(ctx.studentPacket(plain,'1',()=>{}).raw,plain);
console.log('PASS a pupil\'s copy leaves out what only the teacher sees');
