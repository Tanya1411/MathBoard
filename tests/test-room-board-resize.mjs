import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const html=read('board.html'),name=html.match(/src="\.\/(board-core-v\d+\.js)"/)[1],core=read(name);
const start='/* mb717-resize:start */',end='/* mb717-resize:end */';
assert.equal(core.split(start).length,2);assert.equal(core.split(end).length,2);
assert.ok(core.includes('new ResizeObserver(mb717QueueResize).observe(wrap)'));
let draws=0,seq=0,listener,rect={width:320,height:200};const jobs=new Map();
const ctx=vm.createContext({wrap:{getBoundingClientRect:()=>rect},cv:{width:0,height:0},W:0,H:0,dpr:1,gridOriginX:NaN,gridOriginY:NaN,window:{devicePixelRatio:2,addEventListener(type,fn){assert.equal(type,'resize');listener=fn;}},mb995Density:(w,h,d)=>d,draw:()=>draws++,requestAnimationFrame(fn){jobs.set(++seq,fn);return seq;},cancelAnimationFrame(id){jobs.delete(id);}});
vm.runInContext(core.split(start)[1].split(end)[0],ctx);
function frame(){const pending=[...jobs.values()];jobs.clear();for(const fn of pending)fn();}
listener({isTrusted:true});listener({isTrusted:true});ctx.mb717QueueResize();assert.equal(jobs.size,1);assert.equal(draws,0);
frame();assert.equal(draws,1);assert.equal(ctx.cv.width,640);assert.equal(ctx.cv.height,400);assert.equal(ctx.gridOriginX,160);
rect={width:400,height:300};ctx.mb717QueueResize();listener({isTrusted:false});assert.equal(jobs.size,0);assert.equal(draws,2);assert.equal(ctx.cv.width,800);
ctx.mb717QueueResize();ctx.resize();assert.equal(jobs.size,0);assert.equal(draws,3);
frame();assert.equal(draws,3);listener({isTrusted:true});frame();assert.equal(draws,4);
console.log('Board resize: native and observer events coalesced; explicit resize stays synchronous');
