const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8');let count=0;const eq=(a,b)=>{assert.deepEqual(a,b);count++};
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
let frames=[],draws=0,refreshes=0;
class FakeImage {set src(v){this.data=v}}
const ctx=vm.createContext({Image:FakeImage,requestAnimationFrame:f=>{frames.push(f);return frames.length},draw:()=>draws++,window:{mathboardRefreshPageStrip:()=>refreshes++}});
vm.runInContext(`var hist=[],pages=[],IMGS={},imgC={};${slice('function mbImageIds(','function full()')}${slice('var mbHistImageCache=','function mbFreshImageId(')}${slice('var mb622ImageFrame=','function mbOptimizeImage(')}`,ctx);
const run=s=>vm.runInContext(s,ctx),json=s=>JSON.parse(run('JSON.stringify('+s+')'));
// Shared resources counted once, no trimming of current resources, retain two newest snapshots.
for(let i=0;i<100;i++){
 const sizes=Array.from({length:8},(_,j)=>1+(i*13+j*11)%31),budget=i%55;
 const states=Array.from({length:8},(_,j)=>Array.from({length:8},(_,k)=>k).filter(k=>(i+j*3+k*5)%7<3));
 const live=new Set(states.at(-1)); const resources=Object.fromEntries(sizes.map((v,k)=>[k,'x'.repeat(v)]));
 const cost=ss=>[...new Set(ss.flat())].filter(k=>!live.has(k)).reduce((v,k)=>v+sizes[k],0);
 let expected=states.slice();while(expected.length>2&&cost(expected)>budget)expected.shift();
 ctx.states=states;ctx.live=live;ctx.resources=resources;ctx.budget=budget;
 eq(run('mb622TrimImageHistory(states,live,resources,r=>new Set(r),budget)'),cost(expected));eq(json('states'),expected);
}
run(`const mk=(...ids)=>JSON.stringify({pages:[ids.map(iid=>({type:'img',iid}))]});hist=[mk('a','b'),mk('b'),mk('c')];pages=[[{type:'img',iid:'c'}]];IMGS={a:'aaaa',b:'bbbb',c:'cccc',unused:'x'};imgC={a:{},b:{},c:{},unused:{}};mbHistImageCache.set('stale',new Set(['unused']));mbPruneImages()`);
eq(json('Object.keys(IMGS)'),['a','b','c']);eq(json('Object.keys(imgC)'),['c']);eq(run("mbHistImageCache.has('stale')"),false);
run('hist.shift();mbPruneImages()');eq(json('Object.keys(IMGS)'),['b','c']);eq(run('mbHistImageCache.size'),2);
run(`imgC={};IMGS={a:'a',b:'b',c:'c'};getImg('a').onload();getImg('b').onload();getImg('c').onload()`);eq(frames.length,1);eq(draws,0);frames.shift()();eq(draws,1);eq(refreshes,1);
run(`const old=getImg('a');delete imgC.a;getImg('a');old.onload()`);eq(frames.length,0);run(`getImg('a').onload()`);eq(frames.length,1);frames.shift()();eq(draws,2);
eq(run("getImg('missing')===undefined"),true);
// Large filmstrip uses a membership set and does all geometry reads before backing-store changes.
const paint=slice('function mbPaintThumbs(){','// v17.0.3:');assert.match(paint,/live=new Set\(pages\)/);count++;assert.doesNotMatch(paint,/pages\.includes\(/);count++;assert.ok(paint.indexOf('for(const card of release)')>paint.lastIndexOf('getBoundingClientRect()'));count++;
console.log(`PASS: ${count} assertions`);
