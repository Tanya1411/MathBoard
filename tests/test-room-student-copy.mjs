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

// The same for «Посилання на копію уроку».
const core=fs.readFileSync('public/board-core-v718.js','utf8'),from=core.indexOf('function mbPupilCopy(raw)');
vm.runInContext(core.slice(from,core.indexOf('function link132()',from)),ctx);
const whole={pi:1,pages:[[text(20,{text:'SECRET'})],[...lesson.pages[0],text(9,{text:'SECRET',mb954Answer:true}),text(10,{lessonStage:'a',teacherOnly:'a',text:'SECRET'}),text(11,{lessonStage:'b'})],[text(8,{graphId:20})]],imgs:{i3:'SECRET-PHOTO'},
 lessonV4:{title:'Урок',pages:[{title:'SECRET',notes:'SECRET',access:'closed'},{title:'Вправи',notes:'SECRET',blocks:[{name:'SECRET',stage:'a'},{name:'Правило',stage:'b'},{name:'Місце'}]},{title:'Далі',notes:'',blocks:[]}]}};
const link=JSON.parse(ctx.mbPupilCopy(JSON.stringify(whole)));
assert(!/SECRET|teacherOnly|mb954Answer/.test(JSON.stringify(link)));
assert.deepEqual(link.pages.map(p=>p.map(o=>o._id)),[[1,6,7,11],[]]);assert.equal(link.pi,0);
assert.deepEqual(link.lessonV4.pages,[{title:'Вправи',notes:'',blocks:[{name:'Правило',stage:'b'},{name:'Місце'}]},{title:'Далі',notes:''}]);
assert.throws(()=>ctx.mbPupilCopy(JSON.stringify({pages:[[]],lessonV4:{pages:[{access:'closed'}]}})),/закриті/);
assert.equal(ctx.mbPupilCopy(plain),plain);
console.log('PASS a pupil\'s copy leaves out what only the teacher sees');
