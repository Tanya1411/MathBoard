import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const core=readFileSync(new URL('../public/board-core-v718.js',import.meta.url),'utf8');
for(const [suffix,name] of [['485','updateDock'],['555','sync555'],['987','sync'],['169','refresh']]){
 const start='/* mb716-visible-timer-'+suffix+':start */',end='/* mb716-visible-timer-'+suffix+':end */';
 assert.equal(core.split(start).length,2);assert.equal(core.split(end).length,2);
 const source=core.split(start)[1].split(end)[0];
 for(const initialHidden of [true,false]){
  let ticks=0,next=0,listener;const active=new Map();
  const document={hidden:initialHidden,addEventListener(type,fn){assert.equal(type,'visibilitychange');listener=fn;}};
  vm.runInNewContext(source,{document,[name]:()=>ticks++,setInterval(fn,delay){assert.equal(delay,250);active.set(++next,fn);return next;},clearInterval(id){active.delete(id);}});
  assert.equal(active.size,initialHidden?0:1);assert.equal(ticks,0);
  document.hidden=true;listener({});assert.equal(active.size,0);
  document.hidden=false;listener({});assert.equal(active.size,1);assert.equal(ticks,1);
  listener({});assert.equal(active.size,1);assert.equal(ticks,1);
  const tick=[...active.values()][0];tick();assert.equal(ticks,2);
  document.hidden=true;listener({});tick();assert.equal(ticks,2);assert.equal(active.size,0);
  document.hidden=false;listener({});assert.equal(ticks,3);assert.equal(active.size,1);
 }
}
console.log('Board visibility timers: pause, resume and no duplication OK');
