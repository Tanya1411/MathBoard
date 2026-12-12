const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;
function eq(a,b){assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));n++}
function ok(v){assert.ok(v);n++}
function script(id){return html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)</script>'))[1]}
let now=0,events={},docEvents={},frames=new Map(),id=0,drawCalls=0,view={bufferMiB:4},panel;
const context=vm.createContext({window:{addEventListener(k,f){events[k]=f},mb159:{stats:()=>view}},document:{hidden:false,body:{append(p){p.isConnected=true}},createElement(){let nodes={};panel={isConnected:false,setAttribute(){},querySelector(q){return nodes[q]??=(q.includes('report')?{textContent:''}:{})},remove(){this.isConnected=false}};return panel},addEventListener(k,f){docEvents[k]=f},removeEventListener(k){delete docEvents[k]}},draw(){drawCalls++;now+=4;return 77},NOUI:false,items:[{}],performance:{now:()=>now},requestAnimationFrame(f){frames.set(++id,f);return id},cancelAnimationFrame(i){frames.delete(i)}});
vm.runInContext(script('mb360-diagnostics-script'),context);
let {createMetrics,createFrameMeter}=context.window.mb626Diagnostics;
let m=createMetrics(240);eq(m.report(),{draws:0,averageMs:0,maxMs:0,recentSamples:0,p95RecentMs:null});for(const v of [NaN,Infinity,-1])m.add(v);eq(m.report().draws,0);
for(let i=1;i<=1000;i++){m.add(i);const a=m.report();eq(a.draws,i);eq(a.averageMs,(i+1)/2);eq(a.maxMs,i);eq(a.recentSamples,Math.min(i,240));eq(a.p95RecentMs,Math.max(0,i-240)+Math.ceil(Math.min(i,240)*.95));}
let f=createFrameMeter();eq(f.value(),null);for(let i=0;i<=60;i++)f.tick(i*1000/60);eq(f.value(),60);f.tick(5000);eq(f.value(),null);f.reset();eq(f.value(),null);for(let i=0;i<=30;i++)f.tick(i*1000/30);eq(f.value(),30);
const key=()=>events.keydown({ctrlKey:true,altKey:true,code:'KeyD',repeat:false,preventDefault(){}});
const report=()=>JSON.parse(panel.querySelector('[data-mb626-report]').textContent);
const frame=t=>{now=t;let a=[...frames.values()];frames.clear();a.forEach(fn=>fn(t))};
key();eq(frames.size,1);eq(report().version,null);eq(report().fps,null);eq(context.draw(),77);context.NOUI=true;context.draw();context.NOUI=false;
for(let i=1;i<=63;i++)frame(10+i*1000/60);eq(report().draws,1);eq(report().averageMs,4);eq(report().fps,60);eq(report().viewport,view);
context.document.hidden=true;docEvents.visibilitychange();eq(frames.size,0);eq(report().paused,true);eq(report().fps,null);let active=report().activeSeconds;now+=9000;context.draw();docEvents.visibilitychange();eq(report().draws,1);eq(report().activeSeconds,active);
context.document.hidden=false;docEvents.visibilitychange();eq(frames.size,1);eq(report().paused,false);eq(report().fps,null);key();eq(frames.size,0);ok(!docEvents.visibilitychange);ok(!panel.isConnected);eq(context.draw(),77);key();eq(report().draws,0);key();eq(frames.size,0);
let observed;const ac=vm.createContext({window:{},document:{querySelectorAll:()=>[],body:{}},MutationObserver:class{constructor(fn){this.fn=fn}observe(target,opts){observed=opts}}});vm.runInContext(script('mb626-accessibility'),ac);let name=ac.window.mb626Accessibility.nameDialog;
function node(text,attrs={}){return {textContent:text,matches(){return !!attrs.close},closest(){return null},getAttribute(k){return attrs[k]||null},setAttribute(k,v){attrs[k]=v}}}
for(let text of [' Формули ','','×','Системи']){let buttons=[node('×',{close:true}),node('✕',{'aria-label':'Вихід'}),node('OK'),node('×'),node('✖',{'aria-labelledby':'a'})],d=node('');d.querySelector=()=>text?node(text):null;d.querySelectorAll=()=>buttons;name(d);eq(d.getAttribute('aria-label'),text.trim()||null);eq(buttons[0].getAttribute('aria-label'),'Закрити');eq(buttons[1].getAttribute('aria-label'),'Вихід');eq(buttons[2].getAttribute('aria-label'),null);eq(buttons[3].getAttribute('aria-label'),null);eq(buttons[4].getAttribute('aria-label'),null)}
let d=node('',{'aria-labelledby':'original'});d.querySelector=()=>node('new');d.querySelectorAll=()=>[];name(d);eq(d.getAttribute('aria-label'),null);eq(d.getAttribute('aria-labelledby'),'original');ok(observed.subtree);eq(observed.attributeFilter,['open']);
console.log(n+' assertions passed');
