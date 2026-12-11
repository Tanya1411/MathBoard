import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
const src=fs.readFileSync('rooms.js','utf8');
function element(tag='div'){return {tag,children:[],style:{},value:'',hidden:false,disabled:false,textContent:'',setAttribute(){},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes;this.value=''},get lastChild(){return this.children.at(-1)},removeChild(x){this.children=this.children.filter(y=>y!==x)}}}
const els=new Map(),q=k=>{if(!els.has(k))els.set(k,element());return els.get(k)};
const calls=[],messages=[],frames=[];const raw=JSON.stringify({pi:0,pages:[[{_id:1,type:'poly',name:'ABC'}],[{_id:2,type:'circle'}]]});
const t={id:'t1',objectId:1,page:0,revision:2,text:'<img src=x onerror=alert(1)>',by:'Власник',at:123,resolved:false,replies:[]};
const ctx={q,dialog:{},document:{createElement:element,body:element()},session:{room:'a',role:'owner'},revision:2,baseline:raw,conflicted:false,busy:false,syncBusy:false,canEdit:true,inWorkspace:()=>true,bridge:()=>({read:()=>raw,cursorView:()=>({page:0,left:10,top:10,width:100,height:100}),lockPositions:()=>[{id:1,x:60,y:50}]}),canonical:s=>s,auth:()=>({room:'a'}),call:async(action,d)=>{calls.push([action,d]);return {revision:2,threads:[t]}},note:s=>messages.push(s),confirm:()=>true,requestAnimationFrame:fn=>{frames.push(fn);return frames.length},clearTimeout(){},setTimeout(){return 1}};
vm.createContext(ctx);vm.runInContext(src.slice(src.indexOf('let feedback=[]'),src.indexOf('function renderSubmission(){')),ctx);
ctx.setFeedback({revision:2,threads:[t]},'a');
assert.equal(q('[data-feedback-object]').children.length,3);assert.equal(q('[data-feedback-object]').value,'');assert.equal(q('[data-feedback-list]').children[0].children[1].children[1].textContent,t.text);
assert.equal(q('[data-feedback-thread]').value,'');q('[data-feedback-thread]').value='t1';ctx.renderFeedback();assert.equal(q('[data-feedback-jump]').disabled,false);assert.equal(q('[data-feedback-reply]').disabled,false);
frames.shift()();const overlay=ctx.document.body.children[0];assert.equal(overlay.children[0].textContent,'1');
q('[data-feedback-object]').value='1';q('[data-feedback-text]').value='Перевірте кут';await ctx.addFeedback();assert.equal(calls[0][0],'feedback-add');assert.equal(calls[0][1].base,2);assert.equal(calls[0][1].id,1);assert.equal(q('[data-feedback-text]').value,'');
q('[data-feedback-object]').value='1';ctx.revision=3;ctx.renderFeedback();assert.equal(q('[data-feedback-object]').value,'');assert.equal(q('[data-feedback-jump]').disabled,true);await assert.rejects(ctx.addFeedback());
frames.shift()();assert.equal(overlay.hidden,true);ctx.setFeedback({revision:3,threads:[t]},'a');assert.match(q('[data-feedback-list]').children[0].children[0].textContent,/попередня версія/);
ctx.session.role='viewer';ctx.canEdit=false;ctx.renderFeedback();assert.equal(q('[data-feedback-create]').hidden,true);assert.equal(q('[data-feedback-reply-box]').hidden,true);assert.equal(q('[data-feedback-resolve]').hidden,true);
ctx.session.role='editor';ctx.canEdit=true;q('[data-feedback-thread]').value='t1';q('[data-feedback-reply-text]').value='Виправлено';await ctx.changeFeedback('feedback-reply');assert.equal(calls[1][0],'feedback-reply');assert.equal(calls[1][1].text,'Виправлено');
ctx.setFeedback({revision:2,threads:[t]},'other');assert.equal(q('[data-feedback-list]').children.length,1);ctx.resetFeedback();assert.equal(overlay.hidden,true);
console.log('PASS v321: explicit object selection, safe text rendering, exact anchor, marker display, stale marker removal, role controls, replies and room isolation (DOM/API mock)');
