const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;
const eq=(a,b)=>{assert.deepEqual(a,b);n++},ok=x=>{assert.ok(x);n++};
const start=html.indexOf('function mb620DemoBounds('),end=html.indexOf('function mount(host,o)',start),source=html.slice(start,end);
let queue=new Map(),seq=0,draws=0,fail=false,resizeWrites=0,observe=0,disconnected=0,hiddenListeners=new Set(),dialog=null;
class El{constructor(){this.children=[];this.style={};this.classList={contains:()=>false,toggle:()=>{},add:()=>{}};this.value='2600';this.scrollTop=0;this.disabled=false;this.open=false;this.nodes=new Map()}querySelector(k){if(!this.nodes.has(k)){const el=new El();if(k==='canvas')el.width=100,el.height=100;this.nodes.set(k,el)}return this.nodes.get(k)}append(...e){for(const x of e){x.parentElement=this;this.children.push(x)}}replaceChildren(...e){this.children=[];this.append(...e)}setAttribute(){}addEventListener(){}getBoundingClientRect(){return {width:100,height:100,top:0,bottom:100}}showModal(){if(this.failOpen)throw Error('modal');this.open=true}close(){this.open=false;this.onclose?.()}remove(){this.removed=true}}
const plan={target:{type:'line'},objects:[],visual:false,title:'test',steps:[0,1].map(i=>({tool:'Олівець',note:'step '+i,shown:[],marks:[]}))};
const doc={hidden:false,querySelector:()=>null,getElementById:()=>null,body:new El(),createElement:t=>{let e=new El();if(t==='dialog')dialog=e;return e},addEventListener:(k,f)=>{if(k==='visibilitychange')hiddenListeners.add(f)},removeEventListener:(k,f)=>hiddenListeners.delete(f)};
const ctx={document:doc,active:null,items:[],pages:[[]],pi:0,NOUI:false,sel:null,AP:null,W:100,H:100,viewZoom:1,viewPanX:0,viewPanY:0,devicePixelRatio:1,structuredClone,PK:{},mb18v26Plan:()=>plan,mb1271Begin(){},mb1271End(){},drawItemF(){},bbox:o=>o.bounds,geoConstructionGeometry:()=>null,matchMedia:()=>({matches:false}),ResizeObserver:class{constructor(f){this.f=f}observe(){observe++}disconnect(){disconnected++}},requestAnimationFrame:f=>{queue.set(++seq,f);return seq},cancelAnimationFrame:i=>queue.delete(i)};
vm.createContext(ctx);vm.runInContext(source,ctx);
const B=ctx.mb620DemoBounds;eq(Array.from(B([])),[0,0,300,200]);eq(Array.from(B([[1,2,3,4],[-2,3,6,7],[NaN,0,1,1],[9,1,2,3],null])),[-2,2,6,7]);eq(Array.from(B([[-1e308,0,1e308,1]])),[0,0,300,200]);eq(Array.from(B(Array.from({length:160000},(_,i)=>[i,0,i+1,1]))),[0,0,160000,1]);
const realRender=ctx.render, g=new Proxy({}, {get:()=>()=>{}});let ww=0,hh=0;const canvas={get width(){return ww},set width(v){ww=v;resizeWrites++},get height(){return hh},set height(v){hh=v;resizeWrites++},getBoundingClientRect:()=>({width:100,height:100}),getContext:()=>g,style:{},closest:()=>null};
realRender(plan,0,canvas);eq(resizeWrites,2);realRender(plan,1,canvas);eq(resizeWrites,2);assert.throws(()=>realRender(plan,9,canvas),/Невідомий/);n++;
ctx.render=()=>{draws++;if(fail)throw Error('test failure')};
function step(t){const entries=[...queue];queue.clear();for(const [,fn] of entries)fn(t)}
function visibility(h){doc.hidden=h;for(const f of [...hiddenListeners])f()}
let o=ctx.open({type:'line'});ok(o);eq(queue.size,1);eq(hiddenListeners.size,1);step(100);eq(queue.size,1);visibility(true);eq(queue.size,0);eq(dialog.querySelector('[data-play]').textContent,'▶ Продовжити');visibility(false);eq(queue.size,0);dialog.querySelector('[data-play]').onclick();eq(queue.size,1);step(200);eq(queue.size,1);o.close();eq(queue.size,0);eq(hiddenListeners.size,0);eq(ctx.active,null);
o=ctx.open({type:'line'});ctx.items=[];step(300);eq(queue.size,0);eq(hiddenListeners.size,0);eq(ctx.active,null);ok(dialog.removed);
fail=true;o=ctx.open({type:'line'});eq(queue.size,0);ok(dialog.querySelector('[data-note]').textContent.includes('test failure'));eq(dialog.querySelector('[data-play]').textContent,'▶ Продовжити');o.close();fail=false;
o=ctx.open({type:'line'});fail=true;step(400);eq(queue.size,0);ok(dialog.querySelector('[data-note]').textContent.includes('test failure'));o.close();fail=false;
visibility(true);o=ctx.open({type:'line'});eq(queue.size,0);o.close();visibility(false);eq(observe,disconnected);eq(hiddenListeners.size,0);
console.log(`${n} assertions passed: demonstration bounds, canvas buffer, pause, failure, page switch, teardown`);
