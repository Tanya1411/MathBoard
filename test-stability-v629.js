const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;
function eq(a,b){assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));n++}
function throws(fn,r){assert.throws(fn,r);n++}async function rejects(p,r){await assert.rejects(p,r);n++}
function env(){let p=[{type:'img',iid:'i1'},{type:'img',iid:'i2',mb954Answer:true},{type:'img',iid:'i3',hidden:true}],other=[],status={},removed=0,revoked=[],pending=[],clicked=0,fail=false,serialFail=false;let images={i1:{naturalWidth:3,decode:async()=>{}},i2:{naturalWidth:0,decode:async()=>{throw Error('bad hidden')}},i3:{naturalWidth:0}};
 const c={items:p,pages:[p,other],IMGS:{i1:'a',i2:'b',i3:'c'},bg:'grid',CELL:20,UNIT:40,SX:1,SY:1,gridOriginX:0,gridOriginY:0,mb18v17NamesVisible:()=>true,window:{mb128:{getMode:()=> 'teacher'}},msg:status,Blob,Map,Set,Promise,JSON,setTimeout,clearTimeout,setInterval,clearInterval,document:{createElement:()=>({style:{},click(){if(fail)throw Error('blocked');clicked++},remove(){removed++}}),body:{appendChild(){}}},URL:{createObjectURL:()=> 'blob:example',revokeObjectURL:v=>revoked.push(v)},snap:()=>JSON.stringify(c.pages),full:()=>{if(serialFail)throw Error('serialization');return '{}'},commitText(){},commitHist(){},mbImageIds:pages=>new Set(pages.flat().filter(o=>o.type==='img').map(o=>o.iid)),layerHidden:o=>!!o.hidden,getImg:id=>images[id]};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function dl(name,data)'),src.indexOf('// V9.3.5 — export')),c);return {c,p,other,status,images,revoked,stats:()=>({removed,clicked}),fail:()=>fail=true,serialFail:()=>serialFail=true};}
(async()=>{
let a=env(),g=a.c.mb629ExportGuard();g();n++;a.p[0].foo=1;throws(g,/змінився/);
a=env();g=a.c.mb629ExportGuard();a.c.pages.reverse();throws(g,/змінився/);
a=env();g=a.c.mb629ExportGuard();a.c.items=a.other;throws(g,/змінився/);
a=env();g=a.c.mb629ExportGuard();a.c.IMGS.i1='different';throws(g,/змінився/);
a=env();g=a.c.mb629ExportGuard();a.c.bg='lines';throws(g,/змінився/);
a=env();g=a.c.mb629ExportGuard();a.c.gridOriginY=10;throws(g,/змінився/);
a=env();g=a.c.mb629ExportGuard();a.c.window.mb128.getMode=()=> 'student';throws(g,/змінився/);
a=env();let prior=a.c.layerHidden;eq([...a.c.mb629VisibleImages(a.p,{hideAnswers:true})],['i1']);eq(a.c.items===a.p,true);eq(a.c.layerHidden===prior,true);eq([...a.c.mb629VisibleImages(a.p,{hideAnswers:false})],['i1','i2']);await a.c.mbReadyImages(a.p,{hideAnswers:true});n++;await rejects(a.c.mbReadyImages(a.p,{hideAnswers:false}),/bad hidden/);delete a.images.i1;await rejects(a.c.mbReadyImages(a.p,{hideAnswers:true}),/Відсутнє/);
a=env();eq(a.c.dl('x.png',new Blob(['a'])),true);eq(a.stats(),{removed:1,clicked:1});a.fail();eq(a.c.dl('x.pdf','data'),false);eq(a.revoked,['blob:example']);eq(a.stats(),{removed:2,clicked:1});eq(a.c.dl('empty.json',''),false);a.serialFail();eq(a.c.mb629ExportJson(),false);assert.match(a.status.textContent,/serialization/);n++;
a=env();eq(await a.c.mb629Wait(Promise.resolve(42)),42);await rejects(a.c.mb629Wait(Promise.reject(Error('decode'))),/decode/);await rejects(a.c.mb629Wait(new Promise(()=>{}),()=>false,5),/час/);await rejects(a.c.mb629Wait(new Promise(()=>{}),()=>true),/скасовано/);let cancel=false;setTimeout(()=>cancel=true,10);await rejects(a.c.mb629Wait(new Promise(()=>{}),()=>cancel,500),/скасовано/);
eq((await a.c.mb629Blob({toBlob(cb){cb(new Blob(['hello']))}},'image/png')).size,5);await rejects(a.c.mb629Blob({toBlob(cb){cb(null)}},'image/png'),/Не вдалося/);await rejects(a.c.mb629Blob({toBlob(cb){cb(new Blob([]))}},'image/png'),/Не вдалося/);
// Static integration guards: both raster branches verify after async waits and handle download failure.
assert.ok(src.includes("if(!dl('doshka-"));n++;assert.ok(src.includes("if(!dl('urok.pdf'"));n++;assert.ok(src.includes("mkb('Зберегти урок (.json)',mb629ExportJson,flI)"));n++;
console.log(n+' assertions passed');})().catch(e=>{console.error(e);process.exitCode=1});
