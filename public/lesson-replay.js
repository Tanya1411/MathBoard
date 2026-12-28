/* A lesson of a lasting board watched again: every line appears in the order it was written.
   The room keeps the changes (room-worker/replay.mjs), the board's own code draws them (mbReplayStage). */
(function(root){
'use strict';

/* ---------- The course of the lesson: no page, no drawing ---------- */
const INK=new Set(['pen','marker']), LONGEST_PAUSE=2500, ANCHOR=50, WRITING=650;
// One recorded change. The board before it stays intact: unchanged objects are shared by both.
function step(state,e){
 if(e.k)return {pages:e.k.pages,imgs:e.k.imgs||{}};
 let pages=state.pages;const imgs=e.g?{...state.imgs,...e.g}:state.imgs;
 if(e.d){const gone=new Set(e.d);pages=pages.map(pg=>pg.some(o=>gone.has(o._id))?pg.filter(o=>!gone.has(o._id)):pg)}
 if(e.s){
  const where=new Map();pages.forEach((pg,p)=>pg.forEach((o,i)=>where.set(o._id,[p,i])));
  pages=pages.map(pg=>pg.slice());
  const moved=new Set(e.s.filter(([p,o])=>where.has(o._id)&&where.get(o._id)[0]!==p).map(([,o])=>o._id));
  for(const [p,o] of e.s)if(where.has(o._id)&&!moved.has(o._id))pages[p][where.get(o._id)[1]]=o;
  if(moved.size)pages=pages.map(pg=>pg.filter(o=>!moved.has(o._id)));
  for(const [p,o] of e.s)if(!where.has(o._id)||moved.has(o._id)){while(pages.length<=p)pages.push([]);pages[p].push(o)}
 }
 if(e.l){const all=new Map(pages.flat().map(o=>[o._id,o]));pages=e.l.map(pg=>pg.map(id=>all.get(id)).filter(Boolean))}
 return {pages,imgs};
}
function lengthOf(pts){
 if(typeof pts!=='string')return 300;
 const n=pts.split(' ');let sum=0;for(let i=2;i<n.length;i+=2)sum+=Math.hypot(n[i],n[i+1]);return sum/100;
}
const between=(a,v,b)=>Math.max(a,Math.min(v,b));
// Lines saved after they were finished are written again at a hand's pace; long pauses are cut.
function timeline(events){
 const anchors=[],moments=[];let state={pages:[[]],imgs:{}},at=0;
 events.forEach((e,i)=>{
  const before=state,known=new Set();if(e.s)before.pages.forEach(pg=>pg.forEach(o=>known.add(o._id)));
  state=step(before,e);
  const strokes=[];let writing=0;
  for(const [p,o] of e.s||[])if(!known.has(o._id)&&INK.has(o.type)&&!o.face&&o.pts){const ms=between(140,lengthOf(o.pts)/WRITING*1000,1600);strokes.push({id:o._id,from:writing,ms});writing+=ms}
  const squeeze=writing>5000?5000/writing:1;for(const s of strokes){s.from*=squeeze;s.ms*=squeeze}writing*=squeeze;
  let page=e.s?e.s[0][0]:-1;
  if(page<0&&e.d){const gone=new Set(e.d);page=before.pages.findIndex(pg=>pg.some(o=>gone.has(o._id)))}
  if(page<0&&e.l)page=e.l.findIndex((pg,p)=>JSON.stringify(pg)!==JSON.stringify((before.pages[p]||[]).map(o=>o._id)));
  if(page<0)page=moments.length?moments[moments.length-1].page:Math.max(0,state.pages.findIndex(pg=>pg.length));
  page=Math.min(page,state.pages.length-1);
  if(i)at+=Math.max(writing,between(60,e.t-events[i-1].t,LONGEST_PAUSE));
  moments.push({at,writing,strokes,page,t:e.t,ids:new Set([...(e.s||[]).map(([,o])=>o._id)])});
  if(i%ANCHOR===0)anchors.push(state);
 });
 let last=-1,cached=null;
 return {moments,length:at,
  state(i){
   if(i===last)return cached;
   let from=i-i%ANCHOR,s=anchors[from/ANCHOR];
   if(last>=from&&last<i){from=last;s=cached}
   for(let n=from+1;n<=i;n++)s=step(s,events[n]);
   last=i;return cached=s;
  },
  // What is on the board at this moment: the last finished change and how much of the next line is written.
  at(ms){
   let a=0,b=moments.length-1;while(a<b){const m=(a+b+1)>>1;if(moments[m].at-moments[m].writing<=ms)a=m;else b=m-1}
   const m=moments[a],done=ms-(m.at-m.writing);
   return {index:a,strokes:m.strokes.filter(s=>done<s.from+s.ms).map(s=>({id:s.id,part:between(0,(done-s.from)/s.ms,1)}))};
  }
 };
}
root.mbReplayCore={step,timeline};
if(typeof document==='undefined'||!root.document?.head)return;

/* ---------- The player ---------- */
const PLAY='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l12.5-7.5z"/></svg>';
const PAUSE='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6 5h4.5v14H6zM13.5 5H18v14h-4.5z"/></svg>';
const SPEEDS=[1,2,4];
let dialog=null,button=null;
const el=(tag,props={},...children)=>{const n=Object.assign(document.createElement(tag),props);n.append(...children);return n};
const pad=n=>String(n).padStart(2,'0');
const clock=ms=>{const s=Math.floor(ms/1000);return Math.floor(s/60)+':'+pad(s%60)};
const hour=t=>new Date(t).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});
function lessonName(l){
 const minutes=Math.max(1,Math.round((l.end-l.start)/60000)),d=new Date(l.start),year=d.getFullYear()!==new Date().getFullYear();
 return d.toLocaleDateString('uk-UA',{day:'numeric',month:'long',...(year?{year:'numeric'}:{})})+', '+hour(l.start)+' · '+minutes+' хв'+(l.teacher?'':' · без учителя');
}

function open(){
 if(dialog)return;
 const room=root.mbRoomReplay;
 const pick=el('select',{ariaLabel:'Який урок'}),remove=el('button',{type:'button',textContent:'Видалити',title:'Видалити повтор цього уроку',hidden:true}),close=el('button',{type:'button',className:'mbr-close',textContent:'×',ariaLabel:'Закрити повтор'});
 const canvas=el('canvas'),tint=el('i'),message=el('p',{role:'status'}),stageBox=el('div',{className:'mbr-stage'},canvas,tint,message);
 const play=el('button',{type:'button',className:'mbr-play'}),seek=el('input',{type:'range',min:0,max:1000,value:0,step:'any',ariaLabel:'Місце в уроці'}),time=el('output'),speed=el('button',{type:'button',title:'Швидкість'}),fit=el('button',{type:'button',textContent:'Уся сторінка'});
 const d=dialog=el('dialog',{id:'mb-replay',ariaLabel:'Повтор уроку'},el('header',{},el('strong',{textContent:'Повтор'}),pick,remove,close),stageBox,el('footer',{},play,seek,time,speed,fit));
 d.dataset.mb664Ready='1';
 const stage=root.mbReplayStage(canvas);
 let lessons=[],line=null,start=0,pos=0,playing=false,rate=0,whole=false,frame=0,last=0,index=-1,camera=null,goal=null,job=0;
 const say=(text,again)=>{message.replaceChildren(text);message.hidden=!text;if(again)message.append(el('button',{type:'button',textContent:'Повторити',onclick:again}))};

 /* Where to look: the place being written, moving as little as possible. */
 function size(){return {w:Math.max(1,stageBox.clientWidth),h:Math.max(1,stageBox.clientHeight),dpr:Math.min(2,devicePixelRatio||1)}}
 function around(b,most){const s=size(),z=Math.min(most,s.w*.9/Math.max(1,b[2]-b[0]),s.h*.9/Math.max(1,b[3]-b[1]));return {x:(b[0]+b[2])/2,y:(b[1]+b[3])/2,z:Math.max(.02,z)}}
 function look(jump){
  const m=line.moments[index],s=size(),usual=between(.55,s.w/1000,1.3),page=camera?.page===m.page;
  let next=page&&!whole?{...goal}:null;
  if(whole||!next){const b=stage.bounds(m.page);next=b?around(b,whole?1.3:usual):{x:s.w/2/usual,y:s.h/2/usual,z:usual};if(!whole)next.z=Math.max(next.z,usual*.6)}
  const b=!whole&&m.ids.size?stage.bounds(m.page,m.ids):null;
  if(b){
   const w=b[2]-b[0],h=b[3]-b[1],need=Math.min(s.w*.86/Math.max(1,w),s.h*.86/Math.max(1,h));
   next.z=need<next.z?need:Math.max(next.z,Math.min(usual,need));
   const hw=s.w/2/next.z*.88,hh=s.h/2/next.z*.88;
   next.x=between(b[2]-hw,next.x,b[0]+hw);next.y=between(b[3]-hh,next.y,b[1]+hh);
  }
  goal={...next,page:m.page};if(jump||!page)camera={...goal};
 }
 function draw(){
  if(!line)return;
  const now=line.at(pos);
  if(now.index!==index){const jump=Math.abs(now.index-index)>3||index<0;index=now.index;stage.show(line.state(index));look(jump)}
  const s=size();
  stage.draw(line.moments[index].page,{...s,zoom:camera.z,x:s.w/2-camera.x*camera.z,y:s.h/2-camera.y*camera.z},now.strokes);
  tint.hidden=document.documentElement.dataset.boardTheme!=='green'&&document.getElementById('theme')?.value!=='green';
  if(document.activeElement!==seek||playing)seek.value=pos;
  const m=line.moments[index];
  time.value=clock(pos)+' / '+clock(line.length);time.title='Під час уроку це було о '+hour(start+m.t);
  seek.setAttribute('aria-valuetext',clock(pos)+' з '+clock(line.length)+', сторінка '+(m.page+1));
 }
 function settle(ms){
  if(!goal)return false;
  const k=matchMedia('(prefers-reduced-motion: reduce)').matches?1:1-Math.exp(-ms/140),far=Math.abs(goal.x-camera.x)*goal.z>.5||Math.abs(goal.y-camera.y)*goal.z>.5||Math.abs(goal.z/camera.z-1)>.002;
  if(!far){Object.assign(camera,goal);return false}
  camera.x+=(goal.x-camera.x)*k;camera.y+=(goal.y-camera.y)*k;camera.z+=(goal.z-camera.z)*k;return true;
 }
 function tick(now){
  frame=0;if(dialog!==d||!line)return;
  const ms=Math.min(100,now-last);last=now;
  if(playing){pos=Math.min(line.length,pos+ms*SPEEDS[rate]);if(pos>=line.length)setPlaying(false)}
  draw();const moving=settle(ms);
  if((playing||moving)&&!frame)frame=requestAnimationFrame(tick);
 }
 function wake(){if(!frame&&dialog===d){last=performance.now();frame=requestAnimationFrame(tick)}}
 function setPlaying(on){
  playing=on&&!!line;if(playing&&pos>=line.length)pos=0;
  play.innerHTML=playing?PAUSE:PLAY;play.setAttribute('aria-label',playing?'Пауза':'Відтворити');last=performance.now();wake();
 }
 function go(ms){if(!line)return;pos=between(0,ms,line.length);wake()}

 async function photos(events,mine){
  const refs=new Set(JSON.stringify(events.map(e=>[e.k?.imgs,e.g])).match(/mbimg:[a-f0-9]{64}/g)||[]);
  for(const ref of refs){
   if(mine!==job||dialog!==d)return;
   try{const image=new Image();image.src=await root.mbRoomImages.load(ref);await image.decode();if(mine===job&&dialog===d){stage.photo(ref,image);wake()}}catch{/* A photo that is gone leaves an empty place. */}
  }
 }
 async function load(id){
  const mine=++job;line=null;index=-1;camera=goal=null;pos=0;setPlaying(false);
  for(const b of [play,seek,speed,fit])b.disabled=true;
  canvas.width=canvas.height=1;say('Завантажуємо урок…');
  try{
   const events=[];
   for(let part=0;part!==null;){
    const answer=await room.read(id,part);if(mine!==job||dialog!==d)return;
    for(const text of answer.events.split('\n'))if(text)events.push(JSON.parse(text));
    part=answer.next;
   }
   if(!events.length)throw Error('empty');
   line=timeline(events);start=id;seek.max=line.length;say('');
   for(const b of [play,seek,speed,fit])b.disabled=false;
   setPlaying(true);play.focus({preventScroll:true});photos(events,mine);
  }catch{if(mine===job&&dialog===d)say('Не вдалося завантажити урок. ',()=>load(id))}
 }
 async function list(){
  const mine=++job;say('Шукаємо уроки…');
  try{
   lessons=await room.lessons();if(dialog!==d||mine!==job)return;
   pick.replaceChildren(...lessons.map(l=>new Option(lessonName(l),l.id)));
   pick.hidden=!lessons.length;remove.hidden=!lessons.length||!room.owner();
   if(lessons.length)await load(lessons[0].id);else{line=null;canvas.width=canvas.height=1;for(const b of [play,seek,speed,fit])b.disabled=true;setPlaying(false);say('Збережених уроків ще немає.')}
  }catch{if(dialog===d&&mine===job)say('Немає зв’язку. ',list)}
 }
 pick.onchange=()=>load(Number(pick.value));
 remove.onclick=async()=>{
  const id=Number(pick.value);
  if(!await root.mbDialogs.confirm('Видалити повтор уроку «'+pick.selectedOptions[0].text+'»? Сама дошка не зміниться. Учні теж більше не побачать цей повтор.'))return;
  try{await room.remove(id);await list()}catch{say('Не вдалося видалити. Перевірте зв’язок.')}
 };
 play.onclick=()=>setPlaying(!playing);
 canvas.onclick=()=>line&&setPlaying(!playing);
 seek.oninput=()=>go(Number(seek.value));
 speed.onclick=()=>{rate=(rate+1)%SPEEDS.length;speed.textContent=SPEEDS[rate]+'×';speed.setAttribute('aria-label','Швидкість '+SPEEDS[rate])};
 speed.textContent='1×';speed.setAttribute('aria-label','Швидкість 1');
 fit.onclick=()=>{whole=!whole;fit.setAttribute('aria-pressed',String(whole));if(!whole)camera=camera&&{...camera,page:-1};if(line){look(false);wake()}};
 fit.setAttribute('aria-pressed','false');
 // Keys belong to the player, not to the board behind it.
 for(const type of ['keydown','keyup','paste'])d.addEventListener(type,e=>{
  e.stopPropagation();if(type!=='keydown'||e.ctrlKey||e.metaKey||e.altKey||e.target===pick)return;
  if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();if(line)setPlaying(!playing)}
  if(line&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();go(pos+(e.key==='ArrowLeft'?-5000:5000))}
 });
 const resize=new ResizeObserver(()=>{if(line&&index>=0){look(true);wake()}});resize.observe(stageBox);
 close.onclick=()=>d.close();
 d.onclose=()=>{resize.disconnect();cancelAnimationFrame(frame);dialog=null;job++;d.remove();menuButton()?.focus({preventScroll:true})};
 document.body.append(d);d.showModal();setPlaying(false);list();
}

/* ---------- The button: in «Урок» for the teacher, in the menu of the board for a pupil ---------- */
const menuButton=()=>document.getElementById(button?.closest('#mb18-lesson-pop')?'mb18-lesson-btn':'mb18-board-btn');
function install(){
 const room=root.mbRoomReplay,on=!!room?.available();
 document.body.classList.toggle('mb-replay-only',on&&!room.owner()&&!!room.viewOnly?.());
 if(!on){if(button&&!dialog){button.remove();button=null}return}
 if(!button){
  button=el('button',{type:'button',id:'mb-replay-open',textContent:'Повтор уроку',title:'Переглянути минулий урок на дошці'});
  button.setAttribute('aria-haspopup','dialog');button.onclick=()=>{menuButton()?.click();open()};
 }
 const teacher=room.owner(),grid=document.querySelector((teacher?'#mb18-lesson-pop':'#mb18-board-pop')+' .mb18-pop-grid');
 if(grid&&button.parentNode!==grid)grid[teacher?'append':'prepend'](button);
}
document.head.append(el('style',{textContent:`
dialog#mb-replay{position:fixed!important;inset:0!important;box-sizing:border-box!important;width:100vw!important;height:100dvh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;scrollbar-gutter:auto!important;border:0!important;border-radius:0!important;background:var(--panel,#15243a);color:var(--ink,#e8eff8);font:14px/1.4 system-ui,sans-serif}
#mb-replay[open]{display:flex;flex-direction:column}
#mb-replay :is(header,footer){display:flex;align-items:center;gap:8px;flex:none;padding:8px 12px}
#mb-replay header strong{font-size:16px}
#mb-replay select{flex:0 1 auto;min-width:0;max-width:100%;min-height:40px;padding:4px 8px;border:1px solid var(--line,#52647c);border-radius:9px;background:var(--panel,#15243a);color:inherit;font:inherit;font-size:16px}
#mb-replay button{flex:none;min-height:40px;min-width:40px;margin:0;padding:6px 12px;border:1px solid var(--line,#52647c);border-radius:9px;background:transparent;color:inherit;font:600 14px system-ui;cursor:pointer}
#mb-replay button:hover:not(:disabled,[aria-pressed=true]){background:var(--accent-soft,#1f3c55)}
#mb-replay button[aria-pressed=true]{background:#ffe27a;color:#211b0e;border-color:#dec150}
#mb-replay :disabled{opacity:.45;cursor:default}
#mb-replay [hidden]{display:none!important}
#mb-replay .mbr-close{margin-left:auto;font-size:24px;line-height:1;padding:0}
#mb-replay .mbr-play{display:grid;place-items:center;width:46px;height:46px;padding:0;border-radius:50%;background:#ffe27a!important;color:#211b0e;border-color:#dec150}
#mb-replay :focus-visible{outline:2px solid var(--accent,#a5b4fc);outline-offset:2px}
#mb-replay .mbr-stage{position:relative;flex:1 1 0;min-height:0;overflow:hidden;border-block:1px solid var(--line,#52647c)}
#mb-replay canvas{position:absolute;inset:0;width:100%;height:100%;cursor:pointer}
#mb-replay .mbr-stage i{position:absolute;inset:0;pointer-events:none;mix-blend-mode:screen;background:#1d5c3c}
#mb-replay .mbr-stage p{position:absolute;inset:0;display:flex;flex-wrap:wrap;gap:10px;align-items:center;align-content:center;justify-content:center;margin:0;padding:20px;background:var(--panel,#15243a);font-size:16px;text-align:center}
#mb-replay input{flex:1 1 80px;min-width:0;height:40px;margin:0;accent-color:#e0b93a}
#mb-replay output{flex:none;font-variant-numeric:tabular-nums;white-space:nowrap}
body.mb-replay-only #mb18-board-pop :is(.mb18-pop-sec:not(:has(#mb-replay-open)),.mb18-pop-grid>button:not(#mb-replay-open)){display:none!important}
@media(max-width:600px){#mb-replay :is(header,footer){padding:6px 8px;gap:6px}#mb-replay header strong{display:none}#mb-replay footer{flex-wrap:wrap}#mb-replay footer input{order:-1;flex:1 0 100%;height:32px}#mb-replay footer output{flex:1}}
`}));
setInterval(install,1000);install();
root.mbLessonReplay=Object.freeze({open});
})(typeof window==='undefined'?globalThis:window);
