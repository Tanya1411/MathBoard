/* «План і факт»: how long every stage of a lesson really took, beside the minutes planned for it. Nothing has to be started: the time runs
   from the first stage opened to the pupil, and goes to the open stage in front of the teacher.
   A record lives with its page, lessonV4.pages[i].taught = [{at, end, cur, t: {stage: seconds}, with, done}], the newest last.
   Every change of the plan of the board ends the undo steps of pupils, so the record is written there only when a stage opens and when the
   lesson ends; between them it waits in this browser. */
(function(root){
'use strict';
const MIN=60000,QUIET=20*MIN,STEP=2000,KEEP=5,SHORT=3*60;
const good=r=>!!r&&[r.at,r.end].every(Number.isFinite)&&r.end>=r.at&&!!r.t&&typeof r.t==='object'&&!Array.isArray(r.t)&&Object.values(r.t).every(v=>Number.isFinite(v)&&v>=0);
const total=r=>Object.values(r.t).reduce((n,v)=>n+v,0);
const minutes=sec=>Math.round(sec/60);
// Plan and fact of one lesson. `blocks` are its stages in order. Only the stages that were held are compared, because some wait in reserve.
function compare(blocks,r){
 const rows=blocks.map(b=>{
  const plan=Number.isInteger(b.minutes)&&b.minutes>0?b.minutes:null,sec=r.t[b.stage]||0,held=sec>0;
  return {name:b.name,plan,fact:held?minutes(sec):null,diff:held&&plan!==null?minutes(sec)-plan:null};
 });
 const known=new Set(blocks.map(b=>b.stage)),gone=Object.entries(r.t).reduce((n,[k,v])=>known.has(k)?n:n+v,0);
 if(minutes(gone))rows.push({name:'Етапи, яких уже немає на дошці',plan:null,fact:minutes(gone),diff:null});
 const held=rows.filter(x=>x.fact!==null),planned=held.reduce((n,x)=>n+(x.plan||0),0),fact=minutes(total(r));
 // Time without a plan says nothing about the plan.
 const whole=held.length>0&&held.every(x=>x.plan!==null);
 return {rows,fact,plan:whole?planned:null,diff:whole?fact-planned:null};
}
const far=n=>n>0?'на '+n+' хв довше':n<0?'на '+-n+' хв швидше':'точно за планом';
const spent=x=>x.fact===null?'не відкривали':x.fact?x.fact+' хв':'до 1 хв';
function report(title,day,c){
 return [title+(day?', '+day:''),'Тривалість: '+c.fact+' хв'+(c.plan===null?'':', за планом '+c.plan+' хв ('+far(c.diff)+')'),'',
  ...c.rows.map(x=>x.name+': '+(x.plan===null?'':'план '+x.plan+' хв, ')+(x.fact===null?'не відкривали':'факт '+spent(x)))].join('\n');
}
const pure={good,compare,report};
if(typeof module==='object'&&module.exports){module.exports=pure;return}
const api=root.mbBoardPages;if(!api)return;

const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(x=>x!=null&&x!==false));return el};
const LOCAL='mb-lesson-time-v1:'+(new URLSearchParams(location.search).get('mbWorkspace')||'');
// `live` is the lesson that is going on: {key of its page, rec, last: the time counted so far, saved: `at` of its record on the board}.
let live=null,held=null,waiting=null,active=false,unsaved=false,dialog=null,ui=null,button=null,shown={key:0,at:0};
try{const v=JSON.parse(localStorage.getItem(LOCAL));if(v&&good(v.rec))waiting=v}catch{/* Nothing was left here. */}
// The lesson goes on behind any window and during a presentation, where api.owner() says no.
const mine=()=>!root.mbPupil;
const copy=r=>({...r,t:{...r.t}}),stagesOf=page=>page.blocks.filter(b=>b?.stage&&typeof b.name==='string');
const pageOf=(l,list=api.list())=>{const at=list.findIndex((p,i)=>api.pageKey(i)===l.key&&p.blocks.some(b=>b?.stage===l.rec.cur));return at>=0?at:list.findIndex(p=>p.blocks.some(b=>b?.stage===l.rec.cur))};
const records=i=>api.taught(i).filter(good);
function note(){try{if(live)localStorage.setItem(LOCAL,JSON.stringify({key:live.key,saved:live.saved,rec:live.rec}));else if(!unsaved)localStorage.removeItem(LOCAL)}catch{/* The board still has the record. */}}
// Puts the record on the board. When the teacher is in the middle of a movement, the next step tries again.
function save(){
 const l=live||held;if(!l)return;
 const i=pageOf(l);if(i<0){unsaved=!!live;note();return}
 const rec={...l.rec,t:Object.fromEntries(Object.entries(l.rec.t).map(([k,v])=>[k,Math.round(v)]))};
 // What was opened only for a moment on another day is no lesson.
 const rest=records(i).filter(r=>r.at!==l.saved&&r.at!==rec.at&&total(r)>=SHORT);
 if(api.keepTaught(i,[...rest,rec].sort((a,b)=>a.at-b.at).slice(-KEEP))){l.saved=rec.at;unsaved=false;root.mbRoomTouch?.()}else unsaved=true;
 note();
}
function count(now=Date.now()){
 const gap=now-live.last;if(gap<=0)return;
 live.rec.t[live.rec.cur]=(live.rec.t[live.rec.cur]||0)+gap/1000;live.last=live.rec.end=now;
}
function finish(done){
 if(!live)return;
 if(done)live.rec.done=1;held=live;live=null;save();paint();
}
function begin(stage){
 if(!mine())return;
 const list=api.list(),i=api.page;if(!list[i]?.blocks.some(b=>b?.stage===stage))return;
 const now=Date.now(),key=api.pageKey(i);
 if(live&&now-live.last>QUIET)finish(false);
 if(live){
  if(pageOf(live,list)===i){count(now);live.rec.cur=stage;save();paint();return}
  count(now);finish(true);
 }
 waiting=null;
 // A short break, or the lesson ended too early by mistake: it is the same lesson.
 const old=records(i).at(-1);
 if(old&&now-old.end<QUIET&&now>=old.end){
  live={key,rec:copy(old),last:old.done?now:old.end,saved:old.at};delete live.rec.done;count(now);live.rec.cur=stage;
 }else live={key,rec:{at:now,end:now,cur:stage,t:{}},last:now,saved:0};
 held=null;meet(now);save();paint();
}
// Opening stages with nobody there is getting ready. The lesson begins when the pupil comes; without any pupil the whole time counts.
function meet(now){
 if(live.rec.with||!root.mbRoomPupils?.())return false;
 live.rec={at:now,end:now,cur:live.rec.cur,t:{},with:1};live.last=now;return true;
}
// A lesson goes on after a reload of the page.
function resume(){
 const i=pageOf(waiting);if(i<0)return;
 const l=waiting,old=records(i).find(r=>r.at===l.rec.at);waiting=null;
 if(old&&old.end>=l.rec.end&&(old.done||Date.now()-old.end>QUIET)){note();return}
 live={key:l.key,saved:l.saved,rec:l.rec,last:l.rec.end};if(l.rec.done||Date.now()-live.last>QUIET)finish(!!l.rec.done);
}
function step(){
 if(!mine())return;
 if(waiting&&!live)resume();
 if(!live){
  // An undo step from before the end of the lesson does not take its record away.
  if(held){const i=pageOf(held);if(unsaved||i>=0&&!records(i).some(r=>r.at===held.rec.at))save()}
  return;
 }
 const now=Date.now();
 // Long silence means that the lesson was over at the last movement.
 if(now-live.last>QUIET){active=false;finish(false);return}
 if(meet(now))unsaved=true;
 if(active){
  active=false;count(now);
  const list=api.list(),here=pageOf(live,list)===api.page?root.mbStageNow?.():'';if(here)live.rec.cur=here;
  note();
 }
 const i=pageOf(live);if(unsaved||i>=0&&!records(i).some(r=>r.at===live.saved))save();
 paint();
}
const running=()=>total(live.rec)+Math.max(0,Math.min(QUIET,Date.now()-live.last))/1000;
function paint(){
 const b=document.querySelector('#mb-stages .time');
 if(b){
  const on=!!live&&pageOf(live)===api.page;if(b.hidden===on)b.hidden=!on;
  if(on){const text='◷ '+minutes(running())+' хв',tip='Урок триває. План і факт за етапами';if(b.textContent!==text)b.textContent=text;if(b.title!==tip){b.title=tip;b.setAttribute('aria-label',text+'. '+tip)}}
 }
 if(dialog?.open)paintDialog();
}
/* ---------- The window ---------- */
function style(){
 document.head.append($('style',{textContent:`
#mb-lesson-time{width:min(560px,96vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
#mb-lesson-time::backdrop{background:#0006}#mb-lesson-time [hidden]{display:none!important}
#mb-lesson-time header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-lesson-time h2{margin:0;font-size:18px}#mb-lesson-time p{margin:4px 0}#mb-lesson-time .sub{color:var(--muted)}
#mb-lesson-time .sum{margin-top:10px;font-size:20px;font-weight:700}
#mb-lesson-time :is(button,select){min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:var(--panel);font:600 14px system-ui,sans-serif;color:inherit;cursor:pointer}
#mb-lesson-time select{max-width:100%;margin-top:6px}
#mb-lesson-time header button{flex:none;width:44px;padding:0;border:0;font-size:24px;line-height:1}
#mb-lesson-time table{width:100%;margin-top:10px;border-collapse:collapse;font-variant-numeric:tabular-nums}
#mb-lesson-time :is(th,td){padding:7px 4px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
#mb-lesson-time :is(th,td):first-child{width:100%;padding-left:0;text-align:left;white-space:normal;overflow-wrap:anywhere}
#mb-lesson-time thead th{color:var(--muted);font-size:13px;font-weight:600}#mb-lesson-time tbody th{font-weight:600}
#mb-lesson-time [data-off] :is(th,td){color:var(--muted);font-weight:400}#mb-lesson-time [data-now] th::after{content:' · зараз';color:var(--accent)}
#mb-lesson-time [data-late]{color:#e5484d;font-weight:700}
#mb-lesson-time .foot{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}#mb-lesson-time .foot button{flex:1 1 180px}
#mb-lesson-time .main{border-color:#1d4ed8;background:#1d4ed8;color:#fff}
#mb-lesson-time ul{list-style:none;margin:6px 0 0;padding:0}#mb-lesson-time li{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--line)}#mb-lesson-time li span:last-child{flex:none}
#mb-lesson-time summary{margin-top:14px;min-height:32px;font-weight:600;cursor:pointer}
#mb-lesson-time :focus-visible{outline:2px solid var(--accent);outline-offset:1px}`}));
}
const when=at=>new Date(at).toLocaleDateString('uk-UA',{day:'numeric',month:'long'})+', '+new Date(at).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});
// The lesson with the time still running, as it would be written now.
function fresh(i,list){
 const all=records(i);if(!live||pageOf(live,list)!==i)return all;
 const now=copy(live.rec);now.t[now.cur]=running()-total(live.rec)+(now.t[now.cur]||0);
 return [...all.filter(r=>r.at!==live.saved&&r.at!==now.at),now];
}
let drawn='';
function paintDialog(){
 const list=api.list(),i=shown.key?list.findIndex((_,k)=>api.pageKey(k)===shown.key):-1,page=list[i];if(!page){dialog.close();return}
 const all=fresh(i,list),r=all.find(x=>x.at===shown.at)||all.at(-1),on=!!live&&!!r&&r.at===live.rec.at,c=r&&compare(stagesOf(page),r);
 const others=list.flatMap((p,k)=>{const x=k===i?null:fresh(k,list).at(-1);return x?[[p.title,compare(stagesOf(p),x)]]:[]});
 const mark=JSON.stringify([page.title,all.map(x=>x.at),r?.at,on,on&&live.rec.cur,c,others]);if(mark===drawn)return;drawn=mark;
 ui.title.textContent=page.title;ui.none.hidden=!!r;ui.copy.hidden=ui.table.hidden=ui.sum.hidden=!r;ui.end.hidden=!on;ui.next.hidden=!r||on||!root.mbNextLesson;ui.pick.hidden=all.length<2;ui.day.hidden=!r||all.length>1;ui.plan.hidden=!r;
 ui.others.hidden=!others.length;ui.others.lastChild.replaceChildren(...others.map(([t,x])=>$('li',{},$('span',{textContent:t}),$('span',{textContent:x.fact+' хв'+(x.plan===null?'':', план '+x.plan)}))));
 if(!r)return;
 ui.day.textContent=when(r.at);ui.pick.replaceChildren(...all.slice().reverse().map(x=>$('option',{value:x.at,textContent:when(x.at),selected:x===r})));
 ui.sum.textContent=(on?'Урок триває ':'Урок тривав ')+c.fact+' хв';
 ui.plan.textContent=c.plan===null?'Не для всіх етапів указано час, тому порівнюємо лише окремі етапи.':on?'За планом на відкриті етапи '+c.plan+' хв.':'За планом на ці етапи '+c.plan+' хв'+(c.diff?': '+far(c.diff):', так і вийшло')+'.';
 const stages=stagesOf(page);
 ui.rows.replaceChildren(...c.rows.map((x,k)=>{
  const now=on&&stages[k]?.stage===live.rec.cur,row=$('tr',{},$('th',{scope:'row',textContent:x.name}),$('td',{textContent:x.plan===null?'–':x.plan+' хв'}),$('td',{textContent:spent(x)}),$('td',{textContent:x.diff===null||now&&x.diff<0?'':x.diff>0?'+'+x.diff:x.diff<0?'−'+-x.diff:'0'}));
  if(x.fact===null)row.dataset.off='';if(now)row.dataset.now='';if(x.diff>=2)row.lastChild.dataset.late='';return row;
 }));
 ui.text=report(page.title,when(r.at),c);
}
function make(){
 style();
 ui={title:$('p',{className:'sub'}),day:$('p',{className:'sub'}),pick:$('select',{ariaLabel:'Дата уроку',onchange:()=>{shown.at=Number(ui.pick.value);paintDialog()}}),sum:$('p',{className:'sum'}),plan:$('p'),rows:$('tbody'),
  none:$('p',{textContent:'Час ще не записано. Він рахується сам від першого етапу, який ви відкриєте учневі.'}),
  end:$('button',{type:'button',className:'main',textContent:'Завершити урок',onclick:()=>{if(live){shown.at=live.rec.at;count();finish(true);(ui.next.hidden?ui.copy:ui.next).focus()}}}),
  copy:$('button',{type:'button',textContent:'Скопіювати',onclick:async()=>{
   let ok=true;try{await navigator.clipboard.writeText(ui.text)}catch{ok=false}
   ui.copy.textContent=ok?'✓ Скопійовано':'Не вдалося скопіювати';setTimeout(()=>{ui.copy.textContent='Скопіювати'},2000);
  }})};
 ui.table=$('table',{},$('thead',{},$('tr',{},...['Етап','План','Факт','Різниця'].map(t=>$('th',{scope:'col',textContent:t})))),ui.rows);
 ui.next=$('button',{type:'button',textContent:'План наступного уроку',onclick:()=>{const of=shown.key;dialog.close();root.mbNextLesson?.open(of)}});
 ui.others=$('details',{},$('summary',{textContent:'Інші уроки на дошці'}),$('ul'));
 dialog=$('dialog',{id:'mb-lesson-time'},$('header',{},$('h2',{textContent:'План і факт'}),$('button',{type:'button',textContent:'×',ariaLabel:'Закрити',onclick:()=>dialog.close()})),
  ui.title,ui.day,ui.pick,ui.none,ui.sum,ui.plan,ui.table,$('div',{className:'foot'},ui.end,ui.next,ui.copy),ui.others);
 dialog.setAttribute('aria-label','План і факт');dialog.addEventListener('keydown',e=>e.stopPropagation());
 document.body.append(dialog);
}
function open(){
 if(!mine())return;
 const list=api.list();let i=api.page;
 // From a page without stages: the lesson that is going on, or the last one held.
 if(!stagesOf(list[i]).length){const last=k=>fresh(k,list).at(-1)?.end||0;const best=list.reduce((m,_,k)=>last(k)>last(m)?k:m,i);i=best}
 shown={key:api.pageKey(i),at:0};if(!shown.key)return;
 if(!dialog)make();drawn='';if(!dialog.open)dialog.showModal();paintDialog();
}
/* ---------- The button in «Урок» ---------- */
function install(){
 const any=mine()&&api.list().some((p,i)=>stagesOf(p).length&&api.pageKey(i));
 if(!any){button?.remove();button=null;return}
 if(!button){button=$('button',{type:'button',id:'mb-lesson-time-open',textContent:'План і факт',title:'Скільки насправді тривали етапи уроку',onclick:()=>{document.getElementById('mb18-lesson-btn')?.click();open()}});button.setAttribute('aria-haspopup','dialog')}
 const grid=document.querySelector('#mb18-lesson-pop .mb18-pop-grid');if(grid&&button.parentNode!==grid)grid.append(button);
}
for(const type of ['pointerdown','pointermove','wheel','keydown'])root.addEventListener(type,()=>{active=true},{capture:true,passive:true});
root.addEventListener('mb-pages',install);root.addEventListener('pagehide',()=>{if(live&&active)count();note()});
setInterval(step,STEP);
root.mbLessonTime=Object.freeze({begin,open,paint,...pure,
 // When the lesson of a page was held last; what was opened only for a moment is no lesson.
 last:i=>fresh(i,api.list()).filter(r=>total(r)>=SHORT).at(-1)?.end||0,
 // The state before a stage opens, and back to it when that was a mistake.
 mark:()=>({key:live?.key||0,cur:live?.rec.cur||'',old:records(api.page)}),
 undo(was){
  if(!live)return;count();
  const {rec}=live,from=rec.cur;
  if(was.key===live.key){if(was.cur!==from){rec.t[was.cur]=(rec.t[was.cur]||0)+(rec.t[from]||0);delete rec.t[from];rec.cur=was.cur}save()}
  else{const i=pageOf(live);live=null;held=null;unsaved=false;note();if(i>=0&&api.keepTaught(i,was.old))root.mbRoomTouch?.()}
  paint();
 }});
install();
})(typeof window==='object'?window:globalThis);
