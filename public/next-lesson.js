/* «План наступного уроку»: where to begin next time. Homework nobody has handed in, the topics with mistakes, the examples the lesson
   did not reach, and the lesson that follows on the board. Everything is gathered anew each time the window opens and nothing is stored,
   so the same window helps right after a lesson and right before the next one. What could not be read is named, never taken for success. */
(function(root){
'use strict';
const MOST=3,WARM='Розминка зі слабких тем',WARM_MINUTES=5,BLOCKS=30;
const more=(list,n=MOST)=>list.length>n?' та ще '+(list.length-n):'';
/* `f`: {lesson, next: title or '', home: [{name, lesson, closed, here}] not handed in, the newest first, or null when nobody can know,
   weak: [{text, side}] or null while unknown, group, left: [{name, closed, units:[{n, name}]}]}. Gives the steps of the plan in the order of a lesson. */
function build(f){
 const steps=[],shut=(f.home||[]).filter(h=>h.closed),given=(f.home||[]).filter(h=>!h.closed);
 if(shut.length)steps.push({kind:'shut',title:'Відкрити домашнє',lines:['«'+shut[0].name+'» ще закрите, учень його не бачить.']});
 if(given.length)steps.push({kind:'home',title:'Почати з домашнього',lines:[...given.slice(0,MOST).map(h=>h.lesson+(h.name===h.lesson?'':': '+h.name)),(f.group?'Ніхто з групи ще не натиснув':'Учень ще не натиснув')+' «Здати»'+(given.length>MOST?'. Таких робіт ще '+(given.length-MOST):'')+'.']});
 if(f.weak?.length)steps.push({kind:'weak',title:'Повторити в розминці',lines:[...f.weak.slice(0,MOST).map(w=>w.text+', правильно '+w.side),...(f.weak.length>MOST?['Ще тем із помилками: '+(f.weak.length-MOST)+'.']:[])]});
 if(f.left.length)steps.push({kind:'left',title:'Закінчити приклади',lines:f.left.map(g=>{
  const named=g.units.map(u=>u.name||'№ '+u.n);return g.name+': '+(g.units.length===1&&g.units[0].name==='усе'?'увесь етап':named.slice(0,8).join(', ')+more(named,8))+(g.closed?' (етап не відкривали)':'');
 })});
 if(f.next)steps.push({kind:'next',title:'Перейти до нового',lines:[f.next]});
 return steps;
}
const report=(lesson,steps,notes)=>['План після уроку «'+lesson+'»','',...steps.map((s,i)=>(i+1)+'. '+s.title+'\n'+s.lines.map(l=>'   '+l).join('\n')),...(notes.length?['',...notes]:[])].join('\n');
const pure={build,report};
if(typeof module==='object'&&module.exports){module.exports=pure;return}
const api=root.mbBoardPages;if(!api)return;

const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(x=>x!=null&&x!==false));return el};
const mine=()=>!root.mbPupil,stages=p=>p.blocks.filter(b=>b?.stage&&typeof b.name==='string');
const sid=()=>root.mbLasting?.sid?.()||'',same=v=>v.trim().toLocaleLowerCase('uk');
let dialog=null,ui=null,button=null,turn=0,key=0,weak=null;

// The lesson held last; without a record of its time, the last one with something open to the pupil.
function lastLesson(list){
 const held=i=>root.mbLessonTime?.last(i)||0,best=list.reduce((m,p,i)=>stages(p).length&&held(i)>(m<0?0:held(m))?i:m,-1);
 if(best>=0)return best;
 const open=list.findLastIndex(p=>!p.closed&&stages(p).some(b=>!b.closed));
 return open>=0?open:stages(list[api.page]).length?api.page:list.findIndex(p=>stages(p).length);
}
const whole=()=>root.mbStudents?.pupils?.()||[];
const isGroup=()=>whole().find(s=>s.id===sid())?.group===true;
/* Topics with mistakes, by the rules of the map of progress: {rows, notes, group, sign}. */
async function topics(){
 if(!sid()){
  // A board of nobody in particular tells only about itself.
  const sum={};for(const page of JSON.parse(root.mb311RoomBoard.read()).pages)for(const [t,[r,n]] of Object.entries(root.mbPageResults(page).topics)){const row=sum[t]??=[0,0];row[0]+=r;row[1]+=n}
  const found=root.mbProgressMap.build({name:'',day:'',held:0,lessons:[],topics:sum,works:[],cards:[],missing:[],notes:[]});
  return {rows:weakOf(found),notes:[]};
 }
 if(isGroup())return {rows:[],group:true,notes:['У кожного учня групи свої слабкі теми. Їх видно в «Учні» → «Карта прогресу», а розминку складають для обраного учня.']};
 if(!root.mbTeacher?.active())return {rows:[],sign:true,notes:['Щоб побачити слабкі теми, увійдіть через Google.']};
 const id=sid(),name=root.mbLasting.name(),list=whole();
 const map=await root.mbProgressMap.collect({id,name,board:true,held:0,twins:list.some(x=>x.id!==id&&same(x.name)===same(name)),
  groups:list.filter(g=>g.group&&g.board&&g.members?.includes(id)).map(g=>({id:g.id,name:g.name}))});
 return {rows:weakOf(map),notes:map.missing.length?['Не вдалося завантажити: '+map.missing.join(', ')+'. Слабкі теми можуть бути неповні.']:[]};
}
const weakOf=map=>map.sections[0].groups.find(g=>g.kind==='weak')?.rows.map(({text,side,part,total})=>({text,side,right:Math.round(part*total),total}))||[];

function facts(list,i){
 const works=root.mbHomeworkGiven().filter(w=>w.page<=i&&(!w.closed||w.page===i)).reverse(),next=list.findIndex((p,k)=>k>i&&p.objects>0);
 return {lesson:list[i].title,at:i,nextAt:next,next:next<0?'':list[next].title,warm:next<0?'':list[next].blocks.find(b=>b.stage&&b.name===WARM)?.stage||'',group:isGroup(),
  home:works.filter(w=>w.closed||sid()&&!root.mbRoomWork?.known(w.key)).map(w=>({...w,lesson:w.title})),
  weak:weak?.rows||null,left:api.unfinished(i).filter(g=>!g.spare).map(g=>({name:g.name,key:g.key,closed:g.closed,units:g.units.filter(u=>!u.done).map(({n,name})=>({n,name}))})).filter(g=>g.units.length)};
}
// The window steps aside first: nothing on the board moves under an open one.
const away=fn=>()=>{dialog.close();fn()};
const goTo=(i,stage)=>{
 if(i!==api.page&&!api.openPage(i)){api.say('Завершіть поточну дію та спробуйте ще раз.');return false}
 const b=stage&&api.list()[i].blocks.find(b=>(b.stage||b.name)===stage);if(b)api.showBlock(b);root.mbRoomTouch?.();return true;
};
// Tasks from the topics of the plan. On the page of the next lesson they are its first stage.
function warmUp(f,tasks){
 if(f.nextAt>=0&&!goTo(f.nextAt))return;
 if(f.nextAt>=0)api.showBelow();
 const old=new Set(api.looseTasks()),put=root.mbTaskPanel?.putAll(tasks,'');if(!put){api.say('Завершіть поточну дію та спробуйте ще раз.');return}
 const page=api.list()[api.page],count=page.blocks.length;
 if(f.nextAt>=0&&stages(page).length&&count<BLOCKS&&api.gatherOpen(api.looseTasks().filter(o=>!old.has(o)),WARM,undefined,WARM_MINUTES)){const b=api.list()[api.page].blocks.find(b=>b.name===WARM);if(b)api.showBlock(b)}
 api.say('Розминку поставлено на сторінку «'+page.title+'».');root.mbRoomTouch?.();
}
function actions(step,f){
 const b=(text,run,title='')=>$('button',{type:'button',textContent:text,title,onclick:away(run)}),given=f.home.find(h=>!h.closed),shut=f.home.find(h=>h.closed);
 switch(step.kind){
  case 'shut':return [b('Перейти до етапу',()=>goTo(shut.page,shut.stage))];
  case 'home':return [b('Показати домашнє',()=>{if(!root.mbShowWork(given.key))api.say('Цього домашнього на дошці вже немає.')})];
  case 'weak':{
   if(f.warm)return [b('Показати розминку',()=>goTo(f.nextAt,f.warm))];
   const {tasks}=root.mbTopicTasks.warmup(Object.fromEntries(f.weak.slice(0,MOST).map(w=>[w.text,[w.right,w.total]])));
   return tasks.length?[b(f.nextAt<0?'Розминка на дошку':'Розминка на наступний урок',()=>warmUp(f,tasks),f.nextAt<0?'':'Задачі стануть першим етапом уроку «'+f.next+'»')]:[];
  }
  case 'left':return [b('Показати приклади',()=>goTo(f.at,f.left[0].key)),b('Перенести в домашнє',()=>{if(goTo(f.at))root.mbCarryOpen()})];
  case 'next':return [b('Перейти до уроку',()=>goTo(f.nextAt))];
 }
 return [];
}
function style(){
 document.head.append($('style',{textContent:`
#mb-next-lesson{width:min(560px,96vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
#mb-next-lesson::backdrop{background:#0006}#mb-next-lesson [hidden]{display:none!important}
#mb-next-lesson header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-next-lesson h2{margin:0;font-size:18px}#mb-next-lesson h3{margin:0;font-size:16px}#mb-next-lesson p{margin:6px 0 0;overflow-wrap:anywhere}
#mb-next-lesson label{display:grid;gap:4px;margin-top:4px;color:var(--muted);font-size:13px}
#mb-next-lesson :is(button,select){min-height:44px;min-width:0;max-width:100%;box-sizing:border-box;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:var(--panel);font:600 14px system-ui,sans-serif;color:var(--ink);cursor:pointer}
#mb-next-lesson header button{flex:none;width:44px;padding:0;border:0;font-size:24px;line-height:1}
#mb-next-lesson ol{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px;counter-reset:step}
#mb-next-lesson li{display:grid;grid-template-columns:28px minmax(0,1fr);gap:4px 10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;counter-increment:step}
#mb-next-lesson li::before{content:counter(step);display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#1d4ed8;color:#fff;font-weight:700}
#mb-next-lesson li>div{min-width:0;padding-top:2px}#mb-next-lesson .acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}#mb-next-lesson .acts:empty{display:none}
#mb-next-lesson .soft{color:var(--muted);font-size:14px}
#mb-next-lesson .foot{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}#mb-next-lesson .foot button{flex:1 1 180px}
#mb-next-lesson :focus-visible{outline:2px solid var(--accent);outline-offset:1px}`}));
}
function paint(){
 const list=api.list(),i=list.findIndex((_,k)=>api.pageKey(k)===key);if(i<0){dialog.close();return}
 const f=facts(list,i),steps=build(f),notes=[...(weak?.notes||[])];
 if(!sid()&&api.shared)notes.push('Чи здав учень домашнє, видно лише на постійній дошці.');
 if(f.left.length)notes.push('Приклади без записів на дошці. Те, що розв’язали усно або в зошиті, дошка не бачить.');
 const empty=!steps.some(s=>s.kind!=='next');
 ui.pick.replaceChildren(...list.flatMap((p,k)=>stages(p).length||k===i?[$('option',{value:api.pageKey(k),textContent:p.title,selected:k===i})]:[]));
 ui.list.replaceChildren(...steps.map(s=>$('li',{},$('div',{},$('h3',{textContent:s.title}),...s.lines.map(t=>$('p',{textContent:t})),$('div',{className:'acts'},...actions(s,f))))));
 ui.state.hidden=!!weak&&!empty;ui.state.textContent=!weak?'Шукаємо слабкі теми…':weak.sign||notes.some(n=>n.startsWith('Не вдалося'))?'Боргів на дошці не знайдено.':'Боргів немає'+(f.next?', можна починати новий урок.':'.');
 ui.notes.replaceChildren(...notes.map(t=>$('p',{className:'soft',textContent:t})));ui.sign.hidden=!weak?.sign;ui.copy.disabled=!weak||!steps.length;
 ui.text=report(f.lesson,steps,notes.filter(n=>n.startsWith('Не вдалося')));
}
async function load(){
 const now=++turn;weak=null;paint();let found;
 try{found=await topics()}catch(e){console.warn('MathBoard next lesson:',e?.message);found={rows:[],notes:['Не вдалося завантажити слабкі теми.']}}
 if(now===turn&&dialog.open){weak=found;paint()}
}
function make(){
 style();
 ui={pick:$('select',{onchange:()=>{key=Number(ui.pick.value)||ui.pick.value;paint()}}),state:$('p',{className:'soft'}),list:$('ol'),notes:$('div'),
  sign:$('button',{type:'button',textContent:'Увійти через Google',onclick:away(()=>root.mbTeacher.signIn())}),
  copy:$('button',{type:'button',textContent:'Скопіювати план',onclick:async()=>{
   let ok=true;try{await navigator.clipboard.writeText(ui.text)}catch{ok=false}
   ui.copy.textContent=ok?'✓ Скопійовано':'Не вдалося скопіювати';setTimeout(()=>{ui.copy.textContent='Скопіювати план'},2000);
  }})};
 ui.state.setAttribute('role','status');
 dialog=$('dialog',{id:'mb-next-lesson'},$('header',{},$('h2',{textContent:'План наступного уроку'}),$('button',{type:'button',textContent:'×',ariaLabel:'Закрити',onclick:()=>dialog.close()})),
  $('label',{},'Після уроку',ui.pick),ui.list,ui.state,ui.notes,$('div',{className:'foot'},ui.sign,ui.copy));
 dialog.setAttribute('aria-label','План наступного уроку');dialog.addEventListener('keydown',e=>e.stopPropagation());dialog.addEventListener('close',()=>{turn++});
 document.body.append(dialog);
}
// `of`: the key of the page of the lesson that has just ended.
function open(of=0){
 if(!mine()||!api.owner())return;
 const list=api.list(),i=lastLesson(list);key=of||(i>=0?api.pageKey(i):0);if(!key)return;
 if(!dialog)make();if(!dialog.open)dialog.showModal();void load();
}
/* ---------- The button in «Урок» ---------- */
function install(){
 const any=mine()&&api.list().some((p,i)=>stages(p).length&&api.pageKey(i));
 if(!any){button?.remove();button=null;return}
 if(!button){button=$('button',{type:'button',id:'mb-next-lesson-open',textContent:'План наступного уроку',title:'З чого почати: домашнє, слабкі теми, незакінчені приклади',onclick:()=>{document.getElementById('mb18-lesson-btn')?.click();open()}});button.setAttribute('aria-haspopup','dialog')}
 const grid=document.querySelector('#mb18-lesson-pop .mb18-pop-grid');if(grid&&button.parentNode!==grid)grid.append(button);
}
root.addEventListener('mb-pages',install);
root.mbNextLesson=Object.freeze({open,...pure});
install();
})(typeof window==='object'?window:globalThis);
