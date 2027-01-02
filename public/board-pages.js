// Pages of the lesson and pupils: closed pages, pages with a protected task, and named blocks for quick turning.
// The marks live in the lesson plan of the board; on a shared board the server enforces them (room-worker/pages.mjs).
(()=>{'use strict';
const api=window.mbBoardPages,wrap=document.getElementById('wrap');if(!api||!wrap)return;
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(x=>x!=null));return el};
const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
const LOCK='M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',LIST='M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',CROSS='M7 7l10 10M17 7L7 17',UP='M6 15l6-6 6 6',DOWN='M6 9l6 6 6-6',SHUT='M4 12c2-4 5-6 8-6s6 2 8 6c-2 4-5 6-8 6s-6-2-8-6zM5 5l14 14',EYE='M4 12c2-4 5-6 8-6s6 2 8 6c-2 4-5 6-8 6s-6-2-8-6zM12 9.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5z';
const GRIP='M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01';
const NAMES=['Розминка','Правило','Разом','Самостійно','Домашнє завдання'],MOST=30;
document.head.append($('style',{textContent:`
#mb-page-state{position:absolute;z-index:19;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100% - 24px);box-sizing:border-box;padding:6px 6px 6px 12px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);box-shadow:0 5px 18px #0002;font:600 13px system-ui,sans-serif}
#mb-page-state svg{flex:none}
#mb-page-state{pointer-events:none}#mb-page-state button{pointer-events:auto}
#mb-page-state button,#mb-page-menu [data-add]{min-height:36px;padding:6px 12px;border:0;border-radius:9px;background:var(--mm-fill,#654db5);color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer}
#mb-page-closed{position:absolute;z-index:17;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;background:var(--panel);color:var(--ink);border-radius:inherit}
#mb-page-closed svg{width:46px;height:46px;color:var(--accent)}
#mb-page-closed strong{font:700 24px system-ui,sans-serif;overflow-wrap:anywhere}
#mb-page-closed span{font:500 16px system-ui,sans-serif;color:var(--muted)}
#mb18-page-pill [data-mb-pages]{display:inline-flex;align-items:center;justify-content:center;padding:0 6px}
#mb-page-menu{position:absolute;z-index:26;right:12px;bottom:70px;width:min(310px,calc(100% - 24px));max-height:calc(100% - 90px);display:flex;flex-direction:column;overflow:auto;box-sizing:border-box;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);box-shadow:0 10px 30px #0004;font:14px system-ui,sans-serif}
#mb-page-menu>*{flex:none}
#mb-page-menu>.list{flex:0 1 auto;min-height:88px;overflow:auto}
#mb-page-menu>.list:not(:has(.row+.row)){min-height:0;flex:none}
#mb-page-menu h3{margin:0 0 8px;font:700 14px system-ui,sans-serif;overflow-wrap:anywhere}
#mb-page-menu .row{display:flex;align-items:center;gap:4px;margin-bottom:4px}
#mb-page-menu .row>:is(.go,input){flex:1;min-width:0}
#mb-page-menu .grip{display:grid;place-items:center;flex:none;width:28px;height:38px;padding:0;border:0;border-radius:9px;background:transparent;color:var(--muted);cursor:grab;touch-action:none}
#mb-page-menu .grip svg{stroke-width:2.6}
#mb-page-menu .row.moving{position:relative;z-index:1;opacity:.92;background:var(--accent-soft);border-radius:9px}
#mb-page-menu .row.moving .grip{cursor:grabbing}
#mb-page-menu .go,#mb-page-menu .small,#mb-page-menu [data-all]{min-height:38px;padding:6px 10px;border:1px solid var(--line);border-radius:9px;background:transparent;color:inherit;font:600 14px system-ui,sans-serif;text-align:left;cursor:pointer;overflow-wrap:anywhere}
#mb-page-menu .small{display:grid;place-items:center;width:38px;padding:0}
#mb-page-menu input[type=text]{min-height:38px;box-sizing:border-box;padding:6px 10px;border:1px solid var(--accent);border-radius:9px;background:var(--panel);color:inherit;font:600 14px system-ui,sans-serif}
#mb-page-menu .go:hover,#mb-page-menu .small:hover,#mb-page-menu [data-all]:hover{background:var(--accent-soft)}
#mb-page-menu [data-add],#mb-page-menu [data-all]{width:100%;margin-top:4px}
#mb-page-menu [data-all]{text-align:center}
#mb-page-menu label{display:flex;align-items:center;gap:10px;min-height:40px;cursor:pointer}
#mb-page-menu input[type=checkbox]{width:19px;height:19px;flex:none;margin:0;accent-color:#7c63d1}
#mb-page-menu hr{border:0;border-top:1px solid var(--line);margin:10px 0 6px}
#mb-page-menu p{margin:0 0 8px;color:var(--muted);font-size:13px;line-height:1.4}
.page-card .mb-page-lock{position:absolute;right:4px;bottom:4px;display:grid;place-items:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--muted);cursor:pointer}
.page-card .mb-page-lock:hover:not(:disabled){background:var(--accent-soft);color:var(--ink)}
.page-card[data-closed] .mb-page-lock{background:var(--mm-fill,#654db5);color:#fff}
.page-card[data-closed] .page-thumb{opacity:.45}
/* Names of pages need the room more than the words of the save state: its sign is enough, a tap tells the rest. */
@media(max-width:700px){html body #mb709-board-tabs[data-pages]>#mb721-save-indicator{max-width:17px!important;text-overflow:clip;padding-right:0}}
#mb709-board-tabs #mb-homework-go{flex:none;padding:4px 12px;border:1px solid var(--accent);border-radius:8px;background:var(--mm-fill,#654db5);color:#fff;font-weight:700;cursor:pointer}#mb709-board-tabs :is(#mb-homework-done,#mb-homework-photo){flex:none;padding:4px 12px;border:1px solid var(--accent);border-radius:8px;background:none;color:var(--ink);font-weight:700;cursor:pointer}#mb709-board-tabs #mb-homework-done[data-done]{border-color:#2f9e6b}#mb709-board-tabs :is(#mb-homework-go,#mb-homework-done,#mb-homework-photo)[hidden]{display:none!important}#mb709-board-tabs [data-closed]>button[role=tab]{opacity:.6;font-style:italic}#mb709-board-tabs :is(.mb709-close,.mb709-plus)[hidden]{display:none!important}
#mb-page-state{background:var(--mm-fill,#654db5);color:#fff}
#mb-page-state [data-open]{background:#fff;color:#33246f}
#mb-stages{display:flex;align-items:center;gap:4px;flex:none;min-width:0;box-sizing:border-box;margin:5px 10px 0;padding:3px;border:1px solid var(--line);border-radius:10px;background:var(--panel);color:var(--ink);font:600 13px system-ui,sans-serif}
#mb-stages+#wrap#wrap{margin-top:5px!important}
html body.mb-lk-docked #mb-stages{margin-left:var(--lk-offset)}html body.mb-rm-docked #mb-stages{margin-left:var(--rm-left)}
#mb-stages .turn{padding:3px 5px}#mb-stages .turn:disabled{opacity:.3;cursor:default}#mb-stages .turn[hidden],#mb-stages .again[hidden]{display:none}
#mb-stages .time{margin-left:auto;font-variant-numeric:tabular-nums}#mb-stages .time[hidden]{display:none}#mb-stages .time:not([hidden])~:is(.answers,.carry,.again){margin-left:0!important}
#mb-stages .again{box-shadow:inset 0 0 0 1px var(--accent)}#mb-stages .again{margin-left:auto}#mb-stages .answers{margin-left:auto;background:var(--mm-fill,#654db5);color:#fff}#mb-stages .answers[hidden]{display:none}#mb-stages .carry{margin-left:auto;box-shadow:inset 0 0 0 1px var(--accent)}#mb-stages .carry[hidden]{display:none}#mb-stages :is(.answers,.carry):not([hidden])~:is(.carry,.again){margin-left:0}
#mb-stages .list{position:relative;display:flex;gap:4px;min-width:0;overflow-x:auto;overscroll-behavior:contain;scrollbar-width:none;touch-action:pan-x}#mb-stages .list::-webkit-scrollbar{display:none}
#mb-stages button{flex:none;display:flex;align-items:center;gap:6px;max-width:240px;min-height:28px;box-sizing:border-box;padding:3px 11px;border:0;border-radius:7px;background:none;color:inherit;font:inherit;cursor:pointer;touch-action:pan-x;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#mb-stages button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#mb-stages svg{flex:none;width:15px;height:15px}
#mb-stages button:hover{background:var(--accent-soft)}#mb-stages [data-closed]{color:var(--muted)}#mb-stages [data-next]{color:inherit;box-shadow:inset 0 0 0 1px #7c63d1}#mb-stages [aria-current]{background:var(--mm-fill,#654db5);color:#fff}
#mb-stages .moving{position:relative;z-index:1;background:var(--accent-soft);box-shadow:0 3px 10px #0005;cursor:grabbing}
#mb-stages input{box-sizing:content-box;min-width:4ch;max-width:200px;height:26px;padding:0 9px;border:1px solid var(--accent);border-radius:7px;background:none;color:inherit;font:inherit}
#mb-stages input::selection{background:var(--mm-fill,#654db5);color:#fff}
#mb-stages :is(button,input):focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
@media(pointer:coarse){#mb-stages button{min-height:34px}#mb-stages input{height:32px;font-size:16px}}
#mb-make-stage{position:absolute;left:0;top:0;z-index:18;min-height:40px;padding:6px 14px;border:0;border-radius:10px;background:var(--mm-fill,#654db5);color:#fff;box-shadow:0 5px 18px #0003;font:700 14px system-ui,sans-serif;white-space:nowrap;cursor:pointer;touch-action:manipulation}
#mb-page-menu .small[aria-pressed=false]{background:var(--mm-fill,#654db5);color:#fff}
#mb-page-shut{position:absolute;z-index:16;inset:0;box-sizing:border-box;border:5px solid #7c63d1;border-radius:inherit;pointer-events:none}
body:is(.lesson-presenting,.mb939-classroom,.mb128-student-mode) :is(#mb-page-state,#mb-page-shut,#mb-stages,#mb-page-menu,#mb-carry,#mb-block-steps,.mb-page-lock){display:none!important}
body:has(#mb-page-menu,#mb-carry) :is(#mb-room-access,#mb311-sync-badge,#mb-room-places,#mb-room-participant){visibility:hidden}
#mb-page-menu .go[aria-current]{border-color:var(--accent);color:var(--accent)}
#mb-block-steps{position:absolute;z-index:18;right:6px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px}
#mb-block-steps button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);box-shadow:0 3px 12px #0003;cursor:pointer}
#mb-block-steps button:disabled{opacity:.4}
#mb-block-steps span{align-self:center;padding:2px 7px;border-radius:8px;background:var(--panel);color:var(--ink);box-shadow:0 3px 12px #0003;font:700 13px system-ui,sans-serif}#mb-block-steps span[hidden]{display:none}
#mb-teacher-only{position:absolute;z-index:16;inset:0;overflow:hidden;pointer-events:none;border-radius:inherit}
#mb-teacher-only>div{position:absolute;left:0;top:0;box-sizing:border-box;border:2px dashed #7c63d1;border-radius:8px}
#mb-teacher-only button{position:absolute;left:-2px;bottom:calc(100% + 4px);display:flex;align-items:center;gap:6px;min-height:32px;padding:4px 10px;border:0;border-radius:8px;background:var(--mm-fill,#654db5);color:#fff;font:700 13px system-ui,sans-serif;white-space:nowrap;cursor:pointer;pointer-events:auto}
#mb-teacher-only .below button{bottom:auto;top:calc(100% + 4px)}
#mb-teacher-only .left button{left:auto;right:-2px}
@media(pointer:coarse){#mb-teacher-only button{min-height:40px}}
#mb-teacher-only button[hidden]{display:none}#mb-teacher-only .sign button{inset:50% auto auto calc(100% + 4px);transform:translateY(-50%);width:34px;min-height:34px;padding:0;justify-content:center}#mb-teacher-only .sign.left button{inset:50% calc(100% + 4px) auto auto}#mb-teacher-only .sign button span{display:none}
#mb-carry{position:absolute;z-index:27;right:12px;bottom:70px;width:min(380px,calc(100% - 24px));max-height:calc(100% - 90px);display:flex;flex-direction:column;box-sizing:border-box;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);box-shadow:0 10px 30px #0004;font:14px/1.4 system-ui,sans-serif}
#mb-carry h3{margin:0;font-size:15px}#mb-carry p{margin:4px 0 8px;color:var(--muted);font-size:13px}
#mb-carry header{display:flex;align-items:center;justify-content:space-between;gap:8px}#mb-carry header button{display:grid;place-items:center;flex:none;width:38px;height:38px;padding:0;border:0;border-radius:9px;background:none;color:inherit;cursor:pointer}
#mb-carry .list{flex:0 1 auto;min-height:0;overflow:auto}#mb-carry .part{display:flex;align-items:center;gap:10px;margin:0 0 8px}#mb-carry .part>span{flex:0 0 42%;font-weight:600;overflow-wrap:anywhere}
#mb-carry .part>div{display:flex;flex:1;flex-wrap:wrap;gap:6px}#mb-carry summary{min-height:36px;display:flex;align-items:center;cursor:pointer;color:var(--muted);font-weight:600}#mb-carry summary::before{content:'▸';margin-right:6px}#mb-carry details[open] summary::before{content:'▾'}
#mb-carry .pick{min-width:42px;min-height:38px;padding:4px 12px;border:1px solid var(--line);border-radius:9px;background:none;color:inherit;font:600 14px system-ui,sans-serif;cursor:pointer}
#mb-carry .pick[aria-pressed=true]{border-color:transparent;background:var(--mm-fill,#654db5);color:#fff}
#mb-carry .main{flex:none;width:100%;min-height:42px;margin-top:6px;border:0;border-radius:9px;background:var(--mm-fill,#654db5);color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}#mb-carry .main:disabled{opacity:.5;cursor:default}
#mb-carry :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(max-width:700px){#mb-carry{right:6px;bottom:54px}}@media(max-height:480px){#mb-carry{bottom:60px;max-height:calc(100% - 66px)}}@media(max-width:480px){#mb-carry{bottom:98px;max-height:calc(100% - 110px)}}
@media(max-width:700px){#mb-stages{margin:3px 3px 0}#mb-stages+#wrap#wrap{margin-top:3px!important}#mb-stages .list button{max-width:60vw}#mb-teacher-only button{max-width:46vw}#mb-teacher-only button span{overflow:hidden;text-overflow:ellipsis}#mb-page-menu{right:6px;bottom:54px}#mb-page-state button{padding:6px 9px;white-space:nowrap}#mb-page-state{left:8px;transform:none;gap:6px;max-width:calc(100% - 66px)}}
@media(max-height:480px){#mb-page-menu{bottom:60px;max-height:calc(100% - 66px)}}
@media(max-width:480px){#mb-page-menu{bottom:98px}#mb-page-state{font-size:12px}}
`}));

const good=b=>b&&typeof b.name==='string'&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>=1&&b.h>=1;
const blocksOf=page=>page.blocks.filter(good).slice(0,MOST);
const LEFT='M15 6l-6 6 6 6',RIGHT='M9 6l6 6-6 6';
const steps=[],lastBlock=new Map(),lastStage=new Map();
let frames=null,placing=0,tabs=null,naming=null,tap=0,gather=null,undo=null;
let state=null,cover=null,menu=null,launch=null,renaming=-1,queued=0,drawn='',moving=false;

function mark(changes){
 if(!api.mark(changes)){api.say('Завершіть поточну дію та спробуйте ще раз.');return false}
 window.mbRoomTouch?.();return true;
}
const setClosed=(i,closed)=>{if(mark([[i,{closed}]]))api.say(closed?'Сторінку закрито: учень бачить лише її назву.':'Сторінку відкрито для учня.')};

// The teacher and pupils see the same board, so only the exception is named: a page that pupils do not see yet.
// Under the cover a pupil reads why the page is empty.
function paintState(page){
 const owner=api.owner(),closedForMe=!!window.mbPupil&&page.closed;
 if(owner&&page.closed){
  if(!state){
   state=$('div',{id:'mb-page-state'});state.setAttribute('role','status');state.innerHTML=icon(SHUT);
   const open=$('button',{type:'button',textContent:'Відкрити',title:'Відкрити сторінку для учня'});
   open.dataset.open='';open.onclick=()=>setClosed(api.page,false);
   state.append($('span',{textContent:'Учень не бачить цієї сторінки'}),open);wrap.append(state);
  }
 }else{state?.remove();state=null}
 const shut=document.getElementById('mb-page-shut');
 if(owner&&page.closed){if(!shut)wrap.append($('div',{id:'mb-page-shut'}))}else shut?.remove();
 if(closedForMe){
  if(!cover){
   cover=$('div',{id:'mb-page-closed'});cover.setAttribute('role','status');cover.innerHTML=icon(LOCK);
   cover.append($('strong'),$('span',{textContent:'Урок відкриє вчитель'}));wrap.append(cover);
   // A page closed in the middle of a word must not keep the caret under the cover.
   if(document.activeElement?.closest?.('#wrap'))document.activeElement.blur();
  }
  const title=cover.querySelector('strong');if(title.textContent!==page.title)title.textContent=page.title;
 }else{cover?.remove();cover=null}
}
// Stages of the lesson stand above the board by name, in a row of their own, so nothing written is under it. A tap opens a closed one to pupils and leads to an open one;
// the first closed one says so in words. On a personal board there is nobody to open to, so a tap only leads.
// A double tap changes the name and dragging changes the order.
function paintStages(page){
 const stages=blocksOf(page).filter(b=>b.stage),shared=api.shared;
 if(!stages.length||page.closed||!api.owner()){tabs?.remove();tabs=naming=null;return}
 if(moving)return;
 if(naming&&naming.page!==api.page)naming=null;
 if(!tabs){
  const list=$('div',{className:'list'}),time=$('button',{type:'button',className:'time',hidden:true}),answers=$('button',{type:'button',className:'answers',hidden:true}),carry=$('button',{type:'button',className:'carry',hidden:true}),again=$('button',{type:'button',className:'again',hidden:true});
  tabs=$('div',{id:'mb-stages'},list,turnButton(list,-1),turnButton(list,1),time,answers,carry,again);time.onclick=()=>window.mbLessonTime?.open();tabs.prepend(tabs.children[1]);
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Етапи уроку');wrap.before(tabs);
  again.onclick=()=>{const u=undo;undo=null;paintAgain();if(u&&u.page===api.page)u.back()};
  answers.onclick=()=>showAnswers(new Set(answers.keys));carry.onclick=()=>toggleCarry();
  list.onscroll=paintTurns;new ResizeObserver(paintTurns).observe(list);
  // A mouse has only one wheel, and the row has only one way to go.
  list.addEventListener('wheel',e=>{if(e.ctrlKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)||list.scrollWidth<=list.clientWidth)return;e.preventDefault();list.scrollLeft+=e.deltaMode?e.deltaY*24:e.deltaY},{passive:false});
  requestAnimationFrame(()=>requestAnimationFrame(()=>api.refit()));
  // A finger that has taken a stage moves it, and the row must not scroll under it.
  tabs.addEventListener('touchmove',e=>{if(moving&&e.cancelable)e.preventDefault()},{passive:false});tabs.oncontextmenu=e=>e.preventDefault();
 }
 const row=rowOf(tabs),next=shared?stages.find(b=>b.closed):null;let moved=false;
 while(row.children.length>stages.length)row.lastChild.remove();
 stages.forEach((block,k)=>{
  const old=row.children[k],field=naming?.stage===block.stage,key=field?'field '+block.stage:[block.stage,block.name,!!block.closed,block===next,shared].join('\n');
  if(old?.mbKey===key)return;
  const b=field?nameField(block):old?.localName==='button'?old:stageButton();
  b.mbKey=key;b.dataset.stage=block.stage;if(b!==old){if(old)old.replaceWith(b);else row.append(b)}
  if(field){b.focus({preventScroll:true});b.select();showTab(row,b);return}
  b.toggleAttribute('data-closed',!!block.closed);
  if(block===next&&!b.hasAttribute('data-next'))moved=true;b.toggleAttribute('data-next',block===next);
  b.innerHTML=block.closed?icon(SHUT):'';b.append($('span',{textContent:(block===next?'Відкрити: ':'')+block.name}));
  const what=shared&&block.closed?'Відкрити для учня':block.closed?'Учень ще не бачить. Перейти':'Перейти';
  b.title=what+'. Подвійне натискання змінює назву, перетягування змінює порядок';b.setAttribute('aria-label',what+': '+block.name);
 });
 if(moved)showTab(row,row.querySelector('[data-next]'));
 paintAgain();window.mbLessonTime?.paint();paintTurns();
}
const rowOf=el=>el.querySelector('.list');
// Arrows at both ends of the row while some names do not fit. On a phone a finger scrolls it.
function turnButton(list,way){
 const word=way<0?'Попередні етапи':'Наступні етапи',b=$('button',{type:'button',className:'turn',hidden:true,title:word,innerHTML:icon(way<0?LEFT:RIGHT)});
 b.dataset.way=way;b.setAttribute('aria-label',word);
 b.onclick=()=>list.scrollBy({left:way*Math.max(120,list.clientWidth*.7),behavior:'smooth'});return b;
}
function paintTurns(){
 if(!tabs)return;
 const list=rowOf(tabs),[back,ahead]=tabs.querySelectorAll('.turn'),shown=!back.hidden,room=list.clientWidth+(shown?back.offsetWidth+ahead.offsetWidth+8:0);
 const over=!narrow.matches&&list.scrollWidth>room+1;
 if(back.hidden===over)back.hidden=ahead.hidden=!over;
 back.disabled=list.scrollLeft<=1;ahead.disabled=list.scrollLeft+list.clientWidth>=list.scrollWidth-1;
}
// One tap may show pupils something too early, so the way back stands beside it until the next step.
function paintAgain(){
 if(undo&&(undo.page!==api.page||undo.over()))undo=null;
 const b=tabs?.querySelector('.again');if(!b)return;
 b.hidden=!undo;if(undo&&b.title!==undo.title){b.textContent=undo.word||'Закрити знову';b.title=undo.title;b.setAttribute('aria-label',undo.title)}
}
// All answers of the stage the lesson is at, with one tap.
function paintAnswers(stage){
 const b=tabs?.querySelector('.answers');if(!b)return;
 const keys=stage?[...api.answers(stage)]:[],n=keys.length;b.keys=keys;
 if(b.hidden!==!n){b.hidden=!n;paintTurns()}
 if(n&&b.dataset.n!==String(n)){
  b.dataset.n=n;b.innerHTML=icon(EYE);b.append($('span',{textContent:narrow.matches?String(n):n>1?'Показати відповіді ('+n+')':'Показати відповідь'}));
  b.title=n>1?'Показати учневі всі відповіді етапу: '+n:'Показати учневі відповідь етапу';b.setAttribute('aria-label',b.title);
 }
}
function showAnswers(keys){
 if(cutOff())return;
 const marks=api.hiddenMarks(keys);if(!marks.length||!api.reveal(keys))return;
 const page=api.page;
 if(api.shared)undo={page,word:'Сховати знову',title:'Сховати відповіді знову',over:()=>false,back(){if(api.hideAgain(marks)){api.say('Відповіді знову сховано.');window.mbRoomTouch?.()}}};
 paintAgain();window.mbRoomTouch?.();
}
// Only the row itself scrolls; the board under it stays.
function showTab(row,b){
 const from=(b.previousElementSibling||b).offsetLeft;
 if(from<row.scrollLeft||b.offsetLeft+b.offsetWidth>row.scrollLeft+row.clientWidth)row.scrollLeft=from;
}
const TWICE=350;
function stageButton(){
 const b=$('button',{type:'button'}),repaint=()=>{paintStages(api.list()[api.page]);if(launch)paintSteps();return tabs};
 let dragged=false;
 const rename=()=>{naming={stage:b.dataset.stage,page:api.page};repaint()};
 const drop=to=>{
  const blocks=blocksOf(api.list()[api.page]),stages=blocks.filter(q=>q.stage);
  return !!stages[to]&&moveBlock(blocks.findIndex(q=>q.stage===b.dataset.stage),blocks.indexOf(stages[to]));
 };
 // One tap waits for a possible second one, so changing a name never shows a closed stage to pupils.
 b.onclick=e=>{
  const stage=b.dataset.stage,again=tap&&tap.stage===stage;if(tap)clearTimeout(tap.timer);tap=0;
  // The keyboard has no second tap to wait for.
  if(!e.detail)pickStage(stage);else if(dragged)return;else if(again)rename();else tap={stage,timer:setTimeout(()=>{tap=0;pickStage(stage)},TWICE)};
 };
 b.onkeydown=e=>{
  if(e.key==='F2'){e.preventDefault();e.stopPropagation();rename();return}
  const step=e.shiftKey&&{ArrowLeft:-1,ArrowRight:1}[e.key];if(!step)return;
  e.preventDefault();e.stopPropagation();const to=[...b.parentElement.children].indexOf(b)+step;if(drop(to)){const now=repaint();if(now)rowOf(now).children[to]?.focus()};
 };
 // A mouse takes the stage as soon as it moves; a finger holds it first, because a swipe scrolls the row.
 b.onpointerdown=e=>{
  dragged=false;if(moving||e.button||b.parentElement.children.length<2)return;
  let hold=0;
  const stop=()=>{clearTimeout(hold);removeEventListener('pointermove',move,true);removeEventListener('pointerup',stop,true);removeEventListener('pointercancel',stop,true)};
  const take=()=>{stop();dragged=true;drag(b,b,[...b.parentElement.children].indexOf(b),e,true,drop,repaint)};
  const move=q=>{if(Math.hypot(q.clientX-e.clientX,q.clientY-e.clientY)<=6)return;if(e.pointerType==='mouse')take();else stop()};
  addEventListener('pointermove',move,true);addEventListener('pointerup',stop,true);addEventListener('pointercancel',stop,true);
  if(e.pointerType!=='mouse')hold=setTimeout(()=>{if(b.isConnected)take();else stop()},400);
 };
 return b;
}
function nameField(block){
 const {page}=naming,input=$('input',{type:'text',value:block.name,maxLength:60}),fit=()=>{input.style.width=Math.max(4,input.value.length+1)+'ch'};
 let keep=true;
 input.setAttribute('aria-label','Назва етапу');input.oninput=fit;fit();
 input.onkeydown=e=>{e.stopPropagation();if(e.key!=='Enter'&&e.key!=='Escape')return;e.preventDefault();keep=e.key==='Enter';input.blur()};
 input.onblur=()=>{
  const name=input.value.trim(),blocks=blocksOf(api.list()[page]||{blocks:[]});naming=null;
  if(keep&&name&&blocks.some(b=>b.stage===block.stage&&b.name!==name)&&api.setBlocks(page,blocks.map(b=>b.stage===block.stage?{...b,name}:b)))window.mbRoomTouch?.();
  // Later, because a repaint may be what takes the field away.
  requestAnimationFrame(()=>{const now=api.list()[api.page];if(now)paintStages(now);if(launch)paintSteps()});
 };
 return input;
}
function pickStage(stage){
 const block=blocksOf(api.list()[api.page]).find(b=>b.stage===stage);if(!block)return;
 if(block.closed&&api.shared)setStage(block,true);else{if(undo){undo=null;paintAgain()}showBlock(block,false);/* On a personal board nothing is opened for anybody: going to a stage is how its time begins. */if(!api.shared){window.mb169?.follow(stage);if(window.mb169?.get().running!=null)window.mbLessonTime?.begin(stage)}}
}
// Pupils see nothing of a board that has lost its room, so nothing may say that they do.
function cutOff(){
 if(!api.shared||window.mbRoomAccess?.().live!==false)return false;
 api.say('Дошку від’єднано, учень цього не побачить.');return true;
}
function setStage(block,open){
 if(open&&cutOff())return;
 const before=api.view(),was=lastStage.get(api.page),clock=window.mbLessonTime?.mark(),plan=window.mb169?.get().plan.stages,timed=plan?.[window.mb169.get().index]?.key;
 if(!(open?api.openStage(block):api.closeStage(block)))return;
 undo=null;if(open&&api.shared)window.mbLessonTime?.begin(block.stage);
 if(open&&api.shared){
  const after=JSON.stringify(api.view()),{stage,name}=block,find=()=>blocksOf(api.list()[api.page]).find(b=>b.stage===stage);
  undo={page:api.page,title:'Закрити знову: '+name,over:()=>find()?.closed!==false,back(){
   const now=find();if(!now||!api.closeStage(now))return;
   lastStage.set(api.page,was);lastBlock.delete(api.page);if(timed)window.mb169.follow(timed);window.mbLessonTime?.undo(clock);
   // Both screens return to where they were, unless the teacher has already moved the board.
   if(JSON.stringify(api.view())===after)api.backTo(before);
   api.say('Етап «'+name+'» знову закрито.');window.mbRoomTouch?.();
  }};
 }
 if(open)lastStage.set(api.page,block.stage);
 if(open)lastBlock.set(api.page,blocksOf(api.list()[api.page]).findIndex(b=>b.stage===block.stage));
 api.say(open?'Етап «'+block.name+'» відкрито для учня.':'Етап «'+block.name+'» закрито.');window.mbRoomTouch?.();
}
const freeName=blocks=>{const taken=new Set(blocks.map(b=>b.name));return NAMES.find(n=>!taken.has(n))||'Етап '+(blocks.length+1)};
window.mbNewStage=list=>{
 const blocks=blocksOf(api.list()[api.page]);
 if(blocks.length>=MOST){api.say('На сторінці може бути до '+MOST+' блоків.');return}
 if(api.hide(list,{name:freeName(blocks)}))window.mbRoomTouch?.();
};
// «На домашнє»: the selected tasks become the homework of this page, open to the pupil at once. Homework that has already been
// handed in is over, so the next tasks begin a new one.
const homeStage=()=>{const last=blocksOf(api.list()[api.page]).filter(b=>b.stage&&isHomework(b.name)).at(-1);return last&&!window.mbRoomWork?.known(workKey(api.list()[api.page].title,last))?last:null};
window.mbToHomework=list=>{
 if(cutOff())return;
 const page=api.list()[api.page],blocks=blocksOf(page),old=homeStage();
 if(old?.closed){if(api.hide(list,old)){api.say('Додано до етапу «'+old.name+'». Він ще закритий: відкрийте його, коли треба.');window.mbRoomTouch?.()}return}
 if(!old&&blocks.length>=MOST){api.say('На сторінці може бути до '+MOST+' блоків.');return}
 const taken=new Set(blocks.map(b=>b.name)),base=NAMES.at(-1);let name=base;for(let n=2;taken.has(name);n++)name=base+' '+n;
 if(!api.gatherOpen(list,old?.name||name,old?.stage))return;
 api.say(!api.shared?'Додано до домашнього.':page.closed?'Додано до домашнього. Учень побачить його, коли ви відкриєте сторінку.':'Додано до домашнього. Учень відкриє його кнопкою «Домашнє».');window.mbRoomTouch?.();
};
// Nothing to do for answers alone or for tasks that are there already.
window.mbToHomework.can=list=>{const old=homeStage();return list.some(o=>!o.studentWork&&(!old||o.lessonStage!==old.stage))&&list.some(o=>!o.teacherOnly||o.teacherOnly===o.lessonStage)};
// «Не встигли»: at the end of the lesson the examples nobody has written at go to the homework together. The teacher sees the list
// first, because an example solved aloud or in the notebook leaves no trace on the board.
let carry=null,carrySeen={at:0,timer:0,some:false,page:-1};const chosenHome=new Map();
const waitingHome=u=>!u.done&&!u.group.spare,goesHome=u=>chosenHome.get(u.id)??waitingHome(u);
// The button stands in the row while the lesson is at its homework. The board repaints often, so it looks for examples at most twice a second.
function paintCarry(block){
 const b=tabs?.querySelector('.carry');if(!b)return;
 const at=!!block&&isHomework(block.name);
 if(at&&(carrySeen.page!==api.page||performance.now()-carrySeen.at>500)){
  clearTimeout(carrySeen.timer);carrySeen={at:performance.now(),timer:0,page:api.page,some:api.unfinished().some(g=>g.units.some(waitingHome))};
 }else if(at&&!carrySeen.timer)carrySeen.timer=setTimeout(()=>{carrySeen.timer=0;refresh()},600);
 const hidden=!at||!carrySeen.some;
 if(b.hidden!==hidden){b.hidden=hidden;paintTurns();const row=rowOf(tabs),tab=[...row.children].find(t=>t.dataset.stage===block?.stage);if(tab&&!hidden)requestAnimationFrame(()=>showTab(row,tab))}
 const text=narrow.matches?'+ Решта':'Додати невиконане';if(b.textContent!==text){b.textContent=text;b.title='Перенести в домашнє приклади, до яких не дійшли на уроці';b.setAttribute('aria-label',b.title)}
}
function closeCarry(){if(!carry)return;carry.remove();carry=null;chosenHome.clear()}
function toggleCarry(){
 if(carry){closeCarry();return}
 closeMenu();carry=$('section',{id:'mb-carry'});carry.dataset.page=api.page;carry.setAttribute('aria-label','Невиконане в домашнє');wrap.append(carry);paintCarryList();carry.querySelector('.main')?.focus({preventScroll:true});
}
// For the plan of the next lesson: the same list, opened from there.
window.mbCarryOpen=()=>{if(!carry)toggleCarry()};
const examples=n=>n+(n%10===1&&n%100!==11?' приклад':n%10>1&&n%10<5&&(n%100<12||n%100>14)?' приклади':' прикладів');
function paintCarryList(){
 if(!carry)return;if(carry.dataset.page!==String(api.page)||!api.owner()){closeCarry();return}
 const groups=api.unfinished(),now=JSON.stringify([groups.map(g=>[g.name,g.spare,g.units.map(u=>[u.id,u.name,u.done,goesHome(u)])])]);if(carry.mbKey===now)return;carry.mbKey=now;
 const open=carry.querySelector('details')?.open,scrolled=carry.querySelector('.list')?.scrollTop||0,focus=carry.contains(document.activeElement)?document.activeElement.dataset.id:null;
 const shut=$('button',{type:'button',innerHTML:icon(CROSS),title:'Закрити',onclick:closeCarry});shut.setAttribute('aria-label','Закрити');
 const row=g=>$('div',{className:'part'},$('span',{textContent:g.name}),$('div',{},...g.units.map(u=>{
  const on=goesHome(u),b=$('button',{type:'button',className:'pick',textContent:(u.done?'✓ ':'')+(u.name||'№ '+u.n),title:u.done?'Тут уже є записи':'Записів немає'});
  b.dataset.id=u.id;b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',g.name+', '+(u.name||'№ '+u.n)+(u.done?', уже є записи':''));
  b.onclick=()=>{chosenHome.set(u.id,!goesHome(u));paintCarryList()};return b;
 })));
 const list=$('div',{className:'list'},...groups.filter(g=>!g.spare).map(row)),spare=groups.filter(g=>g.spare);
 if(spare.length){const more=$('details',{open:!!open},$('summary',{textContent:'Розминка й запас'}),...spare.map(row));list.append(more)}
 const picked=groups.flatMap(g=>g.units).filter(goesHome),main=$('button',{type:'button',className:'main',disabled:!picked.length,textContent:picked.length?'Перенести '+examples(picked.length):'Оберіть приклади'});
 main.onclick=carryHome;
 carry.replaceChildren($('header',{},$('h3',{textContent:'Невиконане в домашнє'}),shut),
  $('p',{textContent:groups.length?'Позначено приклади без записів. ✓ означає, що там уже писали.':'На цій сторінці немає прикладів для перенесення.'}),list,main);
 list.scrollTop=scrolled;if(focus)[...carry.querySelectorAll('.pick')].find(b=>b.dataset.id===focus)?.focus({preventScroll:true});
}
function carryHome(){
 if(cutOff())return;
 const ids=new Set(api.unfinished().flatMap(g=>g.units).filter(goesHome).map(u=>u.id)),blocks=blocksOf(api.list()[api.page]),old=homeStage();if(!ids.size)return;
 if(!old&&blocks.length>=MOST){api.say('На сторінці може бути до '+MOST+' блоків.');return}
 const taken=new Set(blocks.map(b=>b.name)),base=NAMES.at(-1);let name=base;for(let n=2;taken.has(name);n++)name=base+' '+n;
 const page=api.page,done=api.takeHome(ids,name,old?.stage);if(!done){api.say('Завершіть поточну дію та спробуйте ще раз.');return}
 closeCarry();carrySeen.at=0;
 // On a personal board Ctrl+Z does the same.
 if(api.shared)undo={page,word:'Повернути в урок',title:'Повернути приклади з домашнього в урок',over:()=>false,back(){
  if(done.back()){api.say('Приклади знову на своїх місцях.');window.mbRoomTouch?.()}else api.say('Повернути вже не можна: домашнє змінилося.');
 }};
 const block=blocksOf(api.list()[page]).find(b=>b.stage===done.stage);if(block)api.showBlock(block);if(block&&!done.closed)lastStage.set(page,done.stage);
 paintAgain();
 api.say('У домашнє перенесено: '+examples(done.count)+'.'+(done.closed?' Етап «'+(block?.name||name)+'» ще закритий: відкрийте його для учня.':''));window.mbRoomTouch?.();
}
// Objects just selected together become the next stage with one tap.
function paintGather(){
 const p=api.picked();
 if(!p){gather?.remove();gather=null;return}
 if(!gather){
  gather=$('button',{type:'button',id:'mb-make-stage',textContent:'Зробити етапом уроку',title:'Учень не бачитиме цього, доки ви не відкриєте'});
  gather.onclick=()=>{const now=api.picked();if(now)window.mbNewStage(now.list)};wrap.append(gather);
 }
 const w=gather.offsetWidth,h=gather.offsetHeight,low=wrap.clientHeight-64,x=Math.max(8,Math.min(wrap.clientWidth-w-8,(p.left+p.right-w)/2));
 // Under the selection, or above it when there is no room, and always on the screen.
 const y=p.bottom+34+h<=low?p.bottom+34:Math.max(8,Math.min(low-h,p.top-34-h));
 gather.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
function paintCards(list){
 const owner=api.owner();
 list.forEach((page,i)=>{
  const card=api.card(i);if(!card)return;
  let b=card.querySelector('.mb-page-lock');
  if(!page.closed){b?.remove();delete card.dataset.closed;return}
  if(!b){
   b=$('button',{type:'button',className:'mb-page-lock'});
   b.onclick=e=>{
    e.stopPropagation();
    const at=api.list().findIndex((_,k)=>api.card(k)===card);if(at>=0)setClosed(at,false);
   };
   b.ondblclick=e=>e.stopPropagation();
   card.insertBefore(b,card.querySelector('.mb1702-page-delete'));
  }
  const label=owner?'Учень не бачить. Відкрити':'Урок відкриє вчитель';
  if(b.title!==label){
   b.title=label;b.setAttribute('aria-label',label+': '+page.title);b.innerHTML=icon(owner?SHUT:LOCK);
  }
  b.disabled=!owner;
  card.dataset.closed='';
  card.querySelector('.page-card-count').textContent='Закрито';
 });
}

// The block a person is at: the one under the middle of the screen, else the one they opened last on this page.
function blockAt(blocks){
 const v=api.focus(),last=lastBlock.get(api.page)??-1,holds=b=>b&&v&&v.x>=b.x&&v.x<=b.x+b.w&&v.y>=b.y&&v.y<=b.y+b.h;
 if(holds(blocks[last]))return last;
 const here=blocks.findIndex(holds);return here>=0?here:Math.min(last,blocks.length-1);
}
// The stage the lesson is at: the one opened or chosen last while it is on the screen, else the one in the middle.
// On a shared board pupils are never at a closed stage. A board just loaded is at the last open one.
function stageAt(blocks){
 const v=api.screen(),stages=blocks.filter(b=>b.stage&&!(api.shared&&b.closed)),last=stages.find(b=>b.stage===lastStage.get(api.page));
 const inside=(x,y,b)=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h,seen=v&&{x:v.x-v.w/2,y:v.y-v.h/2,w:v.w,h:v.h};
 if(last&&seen&&inside(last.x+last.w/2,last.y+last.h/2,seen))return last;
 return v&&stages.find(b=>inside(v.x,v.y,b))||last||(api.shared?stages.at(-1):null);
}
// For the record of time: the open stage in front of the teacher.
window.mbStageNow=()=>{const page=api.list()[api.page];return page?stageAt(blocksOf(page))?.stage||'':''};
function stepBlock(delta){
 // On a phone a step goes through the parts of what is shown, and only then to the next block. The parts are the teacher's own view, so the pupil stays with the teacher.
 if(api.stepPart(delta)){window.mbRoomSamePlace?.();return}
 const blocks=blocksOf(api.list()[api.page]),to=blockAt(blocks)+delta;
 if(to<0||to>=blocks.length)return;
 if(showBlock(blocks[to],false,delta<0))api.say('Блок '+(to+1)+' з '+blocks.length+': '+blocks[to].name);
}
// On a phone the bar of pages has no room for two more buttons, so they stand at the edge of the board.
const narrow=matchMedia('(max-width:700px)');let side=null;
function placeSteps(){
 const [back,ahead]=steps.map(s=>s.b);
 if(narrow.matches){if(!side){side=$('div',{id:'mb-block-steps'});wrap.append(side)}side.append(back,$('span',{hidden:true}),ahead)}
 else{launch.before(back);launch.after(ahead);side?.remove();side=null}
}
narrow.addEventListener('change',()=>{if(launch)placeSteps()});
function paintSteps(){
 const page=api.list()[api.page],blocks=page.closed&&window.mbPupil?[]:blocksOf(page),at=blocks.length?blockAt(blocks):-1,part=page.closed&&window.mbPupil?null:api.part();
 const count=side?.querySelector('span');if(count){count.dataset.counter='';count.hidden=!part;const text=part?part.at+1+'/'+part.of:'';if(count.textContent!==text){count.textContent=text;count.setAttribute('aria-label',part?'Частина '+(part.at+1)+' з '+part.of:'')}}
 for(const {b,delta,word} of steps){
  const next=blocks[at+delta],inside=!!part&&part.at+delta>=0&&part.at+delta<part.of;
  b.hidden=!blocks.length&&!part;b.style.display=b.hidden?'none':'';b.disabled=!next&&!inside;
  const label=inside?(delta<0?'Попередня':'Наступна')+' частина: '+(part.at+1+delta)+' з '+part.of:word+' блок'+(next?': '+next.name:'');if(b.title!==label){b.title=label;b.setAttribute('aria-label',label)}
 }
 const now=tabs&&stageAt(blocks)?.stage;paintAnswers(now);paintCarry(blocks.find(b=>b.stage===now));if(pageRow&&window.mbPupil){const list=api.list();paintHandIn(homework(list),list)}
 if(tabs)for(const b of rowOf(tabs).children){if(b.dataset.stage===now)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')}
 menu?.querySelectorAll('.go').forEach((b,k)=>{if(k===at)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});
}
// Frames around answers and hints that pupils do not see, each with its button.
function paintHidden(){
 const places=api.hiddenPlaces(),stages=places.length?new Map(blocksOf(api.list()[api.page]).filter(b=>b.stage).map(b=>[b.stage,b])):null;
 if(!places.length){frames?.remove();frames=null;return}
 if(!frames){frames=$('div',{id:'mb-teacher-only'});wrap.append(frames)}
 const old=new Map([...frames.children].map(el=>[el.dataset.key,el])),W=wrap.clientWidth,PAD=6;
 for(const p of places){
  let el=old.get(p.key);old.delete(p.key);
  if(!el){
   el=$('div');el.dataset.key=p.key;
   const b=$('button',{type:'button',innerHTML:icon(EYE),title:'Учень цього не бачить'});b.append($('span'));
   b.onclick=()=>{
    const stage=blocksOf(api.list()[api.page]).find(q=>q.stage===p.key);
    if(stage)setStage(stage,true);else showAnswers(new Set([p.key]));
   };
   el.append(b);frames.append(el);
  }
  const name=stages.get(p.key)?.name,label=name||(narrow.matches?'Показати':'Показати учневі'),text=el.querySelector('span');if(text.textContent!==label)text.textContent=label;
  const tip='Учень цього не бачить'+(name?'. Відкрити: '+name:''),knob=el.firstChild;if(knob.title!==tip){knob.title=tip;knob.setAttribute('aria-label',name?tip:tip+'. Показати учневі')}
  el.style.transform=`translate(${p.x-PAD}px,${p.y-PAD}px)`;el.style.width=p.w+2*PAD+'px';el.style.height=p.h+2*PAD+'px';
  // On a phone the button of an answer is only a sign beside it; far away from the board there is no room for them, and the row of stages shows all answers.
  el.classList.toggle('sign',narrow.matches&&!name);knob.hidden=narrow.matches&&!name&&api.view().z<.45;
  el.classList.toggle('below',p.y<48);el.classList.toggle('left',p.x+(narrow.matches?name?130:p.w+46:name?200:170)>W);
 }
 for(const el of old.values())el.remove();
}
window.mbBoardPagesDrawn=()=>{if(!placing)placing=requestAnimationFrame(()=>{placing=0;paintHidden();paintGather();if(launch)paintSteps()})};

function showBlock(block,close=true,last=false){
 if(window.mbRoomOwnStep&&!window.mbRoomOwnStep()){api.say('Під час пояснення сторінку гортає вчитель.');return false}
 lastBlock.set(api.page,blocksOf(api.list()[api.page]).findIndex(b=>b.name===block.name&&b.x===block.x&&b.y===block.y));
 if(block.stage)lastStage.set(api.page,block.stage);
 const shown=api.showBlock(block,last);window.mbRoomTouch?.();
 if(close&&(innerWidth<=700||window.mbPupil))closeMenu();
 return shown;
}
function closeMenu(){
 if(!menu)return;
 const kept=menu;menu=null;renaming=-1;moving=false;kept.remove();launch?.setAttribute('aria-expanded','false');
}
function addBlock(){
 const i=api.page,blocks=blocksOf(api.list()[i]),v=api.screen();if(!v)return;
 if(blocks.length>=MOST){api.say('На сторінці може бути до '+MOST+' блоків.');return}
 const name=freeName(blocks);
 // The visible part of the board is given by its centre.
 renaming=blocks.length;
 if(!api.setBlocks(i,[...blocks,{name,x:Math.round(v.x-v.w/2),y:Math.round(v.y-v.h/2),w:Math.max(1,Math.round(v.w)),h:Math.max(1,Math.round(v.h))}]))renaming=-1;
 paintMenu();window.mbRoomTouch?.();
}
// The order of the list is the order of the lesson: stages open and blocks follow one another in it.
function moveBlock(from,to){
 const i=api.page,blocks=blocksOf(api.list()[i]);if(from===to||!blocks[from]||!blocks[to])return false;
 const [block]=blocks.splice(from,1);blocks.splice(to,0,block);
 if(!api.setBlocks(i,blocks))return false;
 lastBlock.delete(i);window.mbRoomTouch?.();api.say('«'+block.name+'»: місце '+(to+1)+' з '+blocks.length+'.');return true;
}
// Moves the k-th of the list, taken by `handle`, down the list or across it. `drop` puts it in its new place, `repaint` draws the list again.
function drag(row,handle,k,e,across,drop,repaint){
 const at=q=>across?q.clientX:q.clientY,scroll=across?'scrollLeft':'scrollTop',shift=v=>v?`translate${across?'X':'Y'}(${v}px)`:'';
 const list=row.parentElement,rows=[...list.children],start=at(e),scrolled=list[scroll],page=api.page;
 const spans=rows.map(r=>across?[r.offsetLeft,r.offsetWidth]:[r.offsetTop,r.offsetHeight]),[own,size]=spans[k],[last,lastSize]=spans.at(-1);
 let to=k,y=start,frame=0;moving=true;row.classList.add('moving');try{handle.setPointerCapture(e.pointerId)}catch{}
 // The others make room for the row, and the list scrolls under a finger held at its edge.
 const place=()=>{
  const by=Math.max(spans[0][0]-own,Math.min(last+lastSize-own-size,y-start+list[scroll]-scrolled)),middle=j=>spans[j][0]+spans[j][1]/2;
  to=k;while(to<rows.length-1&&own+by+size>middle(to+1))to++;while(to<=k&&to>0&&own+by<middle(to-1))to--;
  rows.forEach((r,j)=>{r.style.transform=shift(r===row?by:j>k&&j<=to?-size-4:j<k&&j>=to?size+4:0)});
 };
 const roll=()=>{const b=list.getBoundingClientRect(),[a,z]=across?[b.left,b.right]:[b.top,b.bottom],d=y===start?0:y<a+20?-6:y>z-20?6:0;if(d){list[scroll]+=d;place()}frame=requestAnimationFrame(roll)};
 frame=requestAnimationFrame(roll);
 const end=keep=>{
  cancelAnimationFrame(frame);moving=false;handle.onpointermove=handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=null;
  for(const r of rows)r.style.transform='';row.classList.remove('moving');
  if(keep&&to!==k&&page===api.page)drop(to);repaint();
 };
 handle.onpointermove=q=>{y=at(q);place()};handle.onpointerup=()=>end(true);handle.onpointercancel=handle.onlostpointercapture=()=>end(false);
}
function gripOf(block,k){
 const grip=$('button',{type:'button',className:'grip',innerHTML:icon(GRIP),title:'Перетягніть, щоб змінити порядок'}),repaint=()=>{drawn='';paintMenu()};
 grip.setAttribute('aria-label','Змінити порядок: '+block.name+'. Стрілки вгору та вниз');
 grip.onkeydown=e=>{
  const step={ArrowUp:-1,ArrowDown:1}[e.key];if(!step)return;
  e.preventDefault();e.stopPropagation();if(!moveBlock(k,k+step))return;
  repaint();menu?.querySelectorAll('.grip')[k+step]?.focus();
 };
 grip.onpointerdown=e=>{
  if(moving||e.button)return;e.preventDefault();grip.focus({preventScroll:true});drag(grip.parentElement,grip,k,e,false,to=>moveBlock(k,to),repaint);
 };
 return grip;
}
function blockRow(block,k,owner,i,many){
 if(owner&&renaming===k){
  const input=$('input',{type:'text',value:block.name,maxLength:60});input.setAttribute('aria-label','Назва блока');
  let done=false;
  const finish=save=>{
   if(done)return;done=true;renaming=-1;input.blur();
   const name=input.value.trim(),blocks=blocksOf(api.list()[i]);
   if(save&&name&&blocks[k]&&name!==blocks[k].name){api.setBlocks(i,blocks.map((b,j)=>j===k?{...b,name}:b));window.mbRoomTouch?.()}
   paintMenu();
  };
  input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();finish(e.key==='Enter')}};
  input.onblur=()=>finish(true);
  const names=$('div',{className:'row'},input);
  requestAnimationFrame(()=>{if(input.isConnected){input.focus();input.select()}});
  return names;
 }
 const go=$('button',{type:'button',className:'go',textContent:block.name,title:'Показати блок на весь екран'});go.onclick=()=>showBlock(block);
 if(!owner)return $('div',{className:'row'},go);
 const edit=$('button',{type:'button',className:'small',innerHTML:icon('M5 19l1-4L16.500 4.500l3 3L9 18zM14 7l3 3'),title:'Перейменувати'}),drop=$('button',{type:'button',className:'small',innerHTML:icon(CROSS),title:'Прибрати зі списку'});
 edit.setAttribute('aria-label','Перейменувати: '+block.name);drop.setAttribute('aria-label','Прибрати зі списку: '+block.name);
 edit.onclick=()=>{renaming=k;paintMenu()};
 drop.onclick=()=>{api.setBlocks(i,blocksOf(api.list()[i]).filter((_,j)=>j!==k));paintMenu();window.mbRoomTouch?.()};
 const grip=many?gripOf(block,k):null;
 if(!block.stage)return $('div',{className:'row'},grip,go,edit,drop);
 const see=$('button',{type:'button',className:'small',innerHTML:icon(block.closed?SHUT:EYE),title:block.closed?'Учень не бачить. Відкрити':'Учень бачить. Закрити'});
 see.setAttribute('aria-pressed',String(!block.closed));see.setAttribute('aria-label',see.title+': '+block.name);see.onclick=()=>setStage(block,block.closed);
 return $('div',{className:'row'},grip,go,see,edit,drop);
}
function check(text,on,change){
 const box=$('input',{type:'checkbox',checked:on}),label=$('label',{},box,$('span',{textContent:text}));
 // A field in focus means unfinished writing for the board.
 box.onchange=()=>{box.blur();if(!change(box.checked))box.checked=!box.checked};
 return label;
}
function paintMenu(){
 if(!menu||moving)return;
 const list=api.list(),i=api.page,page=list[i],owner=api.owner(),blocks=blocksOf(page);
 if(!owner&&(!blocks.length||page.closed)){closeMenu();return}
 // Somebody else's change must not take away the field with a half-written name.
 if(menu.contains(document.activeElement)&&document.activeElement.type==='text'&&menu.dataset.page===String(i))return;
 // The board repaints often. Buttons replaced for no reason would lose a press that is under way.
 const now=JSON.stringify([i,page.title,owner,page.closed,page.locked,blocks,renaming,list.map(p=>p.closed),owner&&api.hasWork()]);
 if(menu.childElementCount&&now===drawn)return;
 drawn=now;
 const same=menu.dataset.page===String(i),scrolled=same?menu.querySelector('.list')?.scrollTop||0:0;
 menu.dataset.page=i;menu.setAttribute('aria-label',(owner?'Доступ учня й блоки':'Блоки')+' сторінки');
 menu.replaceChildren($('h3',{textContent:(i+1)+'. '+page.title}));
 // Access stays on top and the list of blocks scrolls by itself, so neither hides the other.
 if(owner){
  menu.append(check('Учень бачить цю сторінку',!page.closed,on=>mark([[i,{closed:!on}]])),
   check('Учень не змінює завдання, а пише поруч',page.locked,on=>mark([[i,{locked:on}]])));
  const later=list.map((p,k)=>({p,k})).filter(({k})=>k>i),open=later.filter(({p})=>!p.closed);
  if(later.length){
   const all=$('button',{type:'button',textContent:open.length?'Закрити всі наступні сторінки':'Відкрити всі наступні сторінки'});all.dataset.all='';
   all.onclick=()=>{mark(later.map(({k})=>[k,{closed:open.length>0}]))};
   menu.append(all);
  }
  if(api.hasWork()){
   const clear=$('button',{type:'button',textContent:'Очистити роботу учня'});clear.dataset.all='';clear.dataset.clear='';
   clear.onclick=async()=>{if(await api.clearPupilWork())window.mbRoomTouch?.()};menu.append(clear);
  }
  if(blocks.some(b=>!isHomework(b.name))){
   const rest=$('button',{type:'button',textContent:'Невиконане в домашнє'});rest.dataset.all='';rest.dataset.carry='';rest.onclick=toggleCarry;menu.append(rest);
  }
  if(page.objects&&window.mbLessonArchive?.available()){
   const away=$('button',{type:'button',textContent:'Прибрати пройдений урок'});away.dataset.all='';away.dataset.away='';
   away.onclick=()=>{closeMenu();void window.mbLessonArchive.putOpen()};menu.append(away);
  }
  menu.append(document.createElement('hr'));
 }
 const rows=$('div',{className:'list'},...blocks.map((b,k)=>blockRow(b,k,owner,i,blocks.length>1)));
 const open=owner?blocks.filter(b=>b.stage&&!b.closed):[];
 menu.append(rows);if(!owner){rows.scrollTop=scrolled;return}
 if(!blocks.length)menu.append($('p',{textContent:'Обведіть кілька об’єктів на дошці й натисніть «Зробити етапом уроку». Учень побачить етап, коли ви його відкриєте.'}));
 const add=$('button',{type:'button',textContent:'+ Блок із того, що на екрані'});add.dataset.add='';add.onclick=addBlock;
 menu.append(add);
 // The next lesson or the next group starts from the beginning again.
 if(open.length>1){
  const shut=$('button',{type:'button',textContent:'Закрити всі етапи'});shut.dataset.all='';shut.dataset.stages='';
  shut.onclick=()=>{for(const b of open)if(!api.closeStage(b))break;window.mbRoomTouch?.()};menu.append(shut);
 }
 // Only now does the list have its final height.
 rows.scrollTop=scrolled;
}
function toggleMenu(){
 if(menu){closeMenu();return}
 closeCarry(); menu=$('section',{id:'mb-page-menu'});wrap.append(menu);launch.setAttribute('aria-expanded','true');paintMenu();
}
document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target)&&!launch?.contains(e.target)&&(window.mbPupil||e.target.closest?.('canvas,dialog,.bar')))closeMenu()},true);
document.addEventListener('pointerdown',e=>{if(carry&&!carry.contains(e.target)&&e.target.closest?.('canvas,dialog,.bar'))closeCarry()},true);
document.addEventListener('pointerdown',e=>{if(naming&&e.target.closest?.('canvas'))document.activeElement?.blur()},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&carry&&!e.defaultPrevented){closeCarry();tabs?.querySelector('.carry:not([hidden])')?.focus({preventScroll:true})}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu&&!e.defaultPrevented){closeMenu();launch?.focus({preventScroll:true})}});

// The same row as on a personal board. There it holds the teacher's boards, here the pages of the shared one.
let pageRow=null;
function paintPageTabs(list){
 if(!api.shared)return;
 if(!pageRow){
  if(document.getElementById('mb709-board-tabs'))return;
  api.tabStyle();
  const strip=$('div',{className:'mb709-strip'}),plus=$('button',{type:'button',className:'mb709-plus',textContent:'+',title:'Нова сторінка'});
  strip.setAttribute('role','tablist');plus.setAttribute('aria-label','Нова сторінка');
  plus.onclick=()=>{if(api.addPage())window.mbRoomTouch?.()};
  const home=$('button',{type:'button',id:'mb-homework-go',textContent:'Домашнє',hidden:true});home.onclick=goHomework;
  const done=$('button',{type:'button',id:'mb-homework-done',hidden:true});done.onclick=handIn;
  const photo=$('button',{type:'button',id:'mb-homework-photo',hidden:true});photo.onclick=openPhotos;
  pageRow=$('nav',{id:'mb709-board-tabs'},strip,plus,home,photo,done);pageRow.dataset.pages='';pageRow.setAttribute('aria-label','Сторінки спільної дошки');
  wrap.before(pageRow);
 }
 const strip=pageRow.firstChild;if(strip.querySelector('.mb709-name-edit'))return;
 const viewer=window.mbRoomAccess?.().canEdit===false;pageRow.querySelector('.mb709-plus').hidden=viewer;
 const home=pageRow.querySelector('#mb-homework-go'),work=window.mbPupil?homework(list):null;home.hidden=!work;
 if(work){home.title='Перейти до домашнього: '+work.name;home.setAttribute('aria-label',home.title)}
 paintHandIn(work,list);
 while(strip.children.length>list.length)strip.lastChild.remove();
 list.forEach((page,i)=>{
  const item=strip.children[i]||strip.appendChild(pageTab(i)),[open,remove]=item.children,on=i===api.page;
  if(open.textContent!==page.title)open.textContent=page.title;
  const hint=page.title+(page.closed?' · учень не бачить':'')+(viewer?'':' · подвійне натискання — перейменувати');
  if(open.title!==hint)open.title=hint;
  open.setAttribute('aria-selected',String(on));item.toggleAttribute('data-closed',page.closed);
  // Only the open page can be deleted here, and only by the teacher.
  remove.hidden=!on||!api.owner();remove.disabled=list.length<=1;remove.setAttribute('aria-label','Видалити сторінку: '+page.title);
  if(item.dataset.active!==String(on)){item.dataset.active=String(on);if(on)requestAnimationFrame(()=>item.scrollIntoView({block:'nearest',inline:'nearest'}))}
 });
}
// The newest homework a pupil may see: a block or a stage by its name, or a whole page. A permanent board keeps the earlier ones above it.
const isHomework=name=>/^\s*(домашн|дз(?![а-яіїєґ]))/i.test(name);
function homework(list){
 for(let i=list.length-1;i>=0;i--){
  const page=list[i];if(page.closed)continue;
  // Places of blocks are known only for the open page, their names for every one.
  const block=[...page.blocks].reverse().find(b=>b&&typeof b.name==='string'&&!b.closed&&isHomework(b.name));
  if(block||isHomework(page.title)&&page.objects)return {i,name:block?.name||page.title,stage:block?.stage,key:workKey(page.title,block)};
 }
 return null;
}
// An exercise the pupil has answered: its topic among the tasks and whether there was no mistake on the way. Null when there is nothing to judge yet.
function exerciseResult(o){
 const lib=o?.kind==='find-error'?window.mbFindError:o?.kind==='order-steps'?window.mbOrderSteps:null,ex=lib?.find(o.kind==='find-error'?o.errorTask:o.orderTask);if(!ex?.skill)return null;
 const ok=o.kind==='find-error'?lib.result(ex,o.errorPicks):lib.result(ex,o.orderRows,o.orderChecked===true,o.orderMissed===true);
 return ok===null?null:{topic:ex.skill,ok};
}
// Results of all exercises of a saved board for the warm-up, { topic title: [right, total] }, as in the results of homework.
window.mbExerciseTopics=raw=>{
 const topics={};
 for(const o of JSON.parse(raw).pages.flat()){const r=exerciseResult(o);if(r){const row=topics[r.topic]??=[0,0];if(r.ok)row[0]++;row[1]++}}
 return topics;
};
// The same for one person on the board of a group. `answers` come from the room (room-worker/exercises.mjs); an exercise
// that is no longer on the board does not count, as on the board of one pupil.
window.mbExerciseTopicsOf=(raw,answers)=>{
 const topics={},done=new Set();
 for(const o of JSON.parse(raw).pages.flat()){
  const task=o?.kind==='find-error'?o.errorTask:o?.kind==='order-steps'?o.orderTask:null;if(task===null)continue;
  const key=o.kind+':'+(typeof task==='string'&&task.length<=64?task:'#'+o._id);if(done.has(key)||!Object.hasOwn(answers,key))continue;
  done.add(key);const [answer]=answers[key];
  const r=exerciseResult(o.kind==='find-error'?{...o,errorPicks:[answer]}:{...o,orderRows:(o.orderRows||[]).map((_,i)=>i+1),orderChecked:true,orderMissed:answer!==true});
  if(r){const row=topics[r.topic]??=[0,0];if(r.ok)row[0]++;row[1]++}
 }
 return topics;
};
// Everything on a page that the board itself can judge: `count` by kind of task and `topics` by title, both as [right, all].
// `weak` also names the topics of wrong answers.
window.mbPageResults=page=>{
 const show=v=>{try{return new TextDecoder().decode(Uint8Array.from(atob(v),c=>c.charCodeAt(0)))}catch{return ''}};
 const count={tasks:[0,0],errors:[0,0],order:[0,0],steps:[0,0]},topics={},weak=new Set(),add=(key,ok)=>{count[key][1]++;if(ok)count[key][0]++};
 const learn=(topic,ok)=>{const row=topics[topic]??=[0,0];if(ok)row[0]++;else weak.add(topic);row[1]++};
 for(const o of page){
  const exercise=exerciseResult(o);if(exercise)learn(exercise.topic,exercise.ok);
  if(o.mbTask&&o.mbTaskKey&&o.mbTaskReply){
   const ok=window.mbTaskCheck?.check(o.mbTaskReply,show(o.mbTaskKey),String(o.text||'').replace(/^\d+\. /,''));if(typeof ok!=='boolean')continue;
   add('tasks',ok);const topic=String(o.mbTaskRef||'').split('|')[1];if(topic)learn(topic,ok);
  }else if(o.kind==='find-error'&&o.errorPicks?.length){const ex=window.mbFindError?.find(o.errorTask);if(ex)add('errors',window.mbFindError.solved(ex,o.errorPicks))}
  else if(o.kind==='order-steps'&&o.orderChecked===true&&Array.isArray(o.orderRows)&&window.mbOrderSteps)add('order',window.mbOrderSteps.solved(o.orderRows));
  else if(o.kind==='steps113'&&o.steps113?.rows?.length>1&&window.mbSteps){
   const states=window.mbSteps.check(window.mbSteps.norm(o.steps113).rows).map(r=>r.s);
   // A line the board cannot read is judged by the teacher.
   if(states.includes('bad'))add('steps',false);else if(!states.includes('unknown'))add('steps',true);
  }
 }
 return {count,topics,weak:[...weak]};
};
// What a saved board tells about the lesson, for the summary for parents: `page` is the open page. Without it the lesson
// is the last open page when later ones are still closed, or else the page on which the board was saved.
// `kept` are lessons put away after this one began, [{id, raw, after}] as the room gives them, the newest last. They take
// their places among the pages, and the lesson is the later one of them and the page above; `past`: another lesson has
// begun since, so the board no longer shows this one. `pick` is the key of the page that the teacher has chosen.
window.mbLessonFacts=(raw,page=-1,{kept=[],past=false,pick=''}={})=>{
 const d=JSON.parse(raw),plan=Array.from(d.pages,(_,i)=>d.lessonV4?.pages?.[i]),closed=i=>plan[i]?.access==='closed';
 const keys=d.pages.map(pg=>pg.length?'p'+pg[0]._id:''),pages=d.pages.map((pg,i)=>({key:keys[i],title:plan[i]?.title||'Сторінка '+(i+1)})).filter(p=>p.key);
 if(!d.pages[page]||kept.length&&closed(page))page=d.pages.some((_,i)=>closed(i))?d.pages.findLastIndex((pg,i)=>!closed(i)&&pg.length):Number.isInteger(d.pi)&&d.pages[d.pi]?d.pi:0;
 if(kept.length){
  const open=d.pages[page]?.length&&!past?d.pages[page]:null;
  // The newest first, as if they came back to the board one by one (archiveRestore in room-worker/archive.mjs).
  for(const l of kept.slice().reverse()){
   const one=JSON.parse(l.raw),after=new Set(l.after),next=d.pages.findIndex(pg=>pg.some(o=>after.has(o._id))),at=next<0?d.pages.length:next;
   d.pages.splice(at,0,one.pages[0]);plan.splice(at,0,one.lessonV4?.pages?.[0]);keys.splice(at,0,'a'+l.id);
  }
  page=d.pages.findLastIndex((pg,i)=>pg===open||keys[i].startsWith('a')&&!closed(i));
 }
 if(pick)page=keys.indexOf(pick);
 if(page<0)return {key:'',pages,title:'',homework:'',stages:[],weak:[],results:[]};
 const title=i=>/^Сторінка \d+$/.test(plan[i]?.title||'')?'':plan[i]?.title||'';
 // A stage counts when pupils have seen it; a plain block has no such mark.
 const blocks=i=>(plan[i]?.blocks||[]).filter(b=>b&&typeof b.name==='string'&&(!b.stage||d.pages[i].some(o=>o.lessonStage===b.stage)&&!d.pages[i].some(o=>o.lessonStage===b.stage&&o.teacherOnly===b.stage)));
 let homework='';
 for(let i=page;i<d.pages.length&&!homework;i++){
  // Homework that is on the board now belongs to a later lesson.
  if(closed(i)||past&&keys[page].startsWith('a')&&!keys[i].startsWith('a'))continue;
  const block=blocks(i).findLast(b=>isHomework(b.name));
  if(block||isHomework(title(i))&&d.pages[i].length)homework=[title(i),block?.name].filter((v,n,all)=>v&&all.indexOf(v)===n).join(', ');
 }
 const stages=[...new Set(blocks(page).filter(b=>b.stage&&!isHomework(b.name)).map(b=>b.name.replace(/\s*\d+$/,'')))];
 const {count,weak}=window.mbPageResults(d.pages[page]);
 return {key:keys[page],pages,title:title(page),homework,stages,weak,
  results:[['tasks','Задачі на дошці: правильно'],['errors','«Знайди помилку»: знайдено'],['order','«Склади розв’язок»: правильно'],['steps','Розв’язання по рядках: без помилок']].filter(([k])=>count[k][1]).map(([k,text])=>text+' '+count[k][0]+' з '+count[k][1])};
};
// room-worker/handed.mjs has the same rule and the same keys.
const workKey=(title,block)=>block?.stage?'s:'+block.stage:'n:'+title+'|'+(block?.name||'');
// Every homework on the board in the order of pages, [{key, page, title, name, stage, closed}]; a page closed to pupils hides its homework.
window.mbHomeworkGiven=()=>api.list().flatMap((p,page)=>{
 const row=(name,block)=>({key:workKey(p.title,block),page,title:p.title,name,stage:block?.stage||block?.name||'',closed:p.closed||!!block?.closed}),list=p.blocks.filter(b=>b&&typeof b.name==='string'&&isHomework(b.name)).map(b=>row(b.name,b));
 return list.length||!isHomework(p.title)||!p.objects?list:[row(p.title)];
});
// The objects of a page by homework, [{key, objects}]; what is not homework has an empty key.
window.mbHomeworkParts=(page,meta)=>{
 const title=meta?.title||'',parts=new Map([['',[]]]),blocks=(meta?.blocks||[]).filter(b=>b&&typeof b.name==='string'&&isHomework(b.name));
 const inside=(o,b)=>b.stage?o.lessonStage===b.stage:o.a?.x>=b.x&&o.a.x<=b.x+b.w&&o.a.y>=b.y&&o.a.y<=b.y+b.h;
 for(const o of page){const b=blocks.find(b=>inside(o,b)),key=b?workKey(title,b):isHomework(title)?workKey(title):'';if(!parts.has(key))parts.set(key,[]);parts.get(key).push(o)}
 return [...parts].map(([key,objects])=>({key,objects}));
};
// «Здати» is there while the pupil is at the homework; the teacher is told at once.
let sending=false;
function paintHandIn(work,list){
 const b=pageRow?.querySelector('#mb-homework-done');if(!b)return;
 const room=window.mbRoomWork,here=!!work&&!!room?.available()&&work.i===api.page&&(!work.stage||stageAt(blocksOf(list[work.i]))?.stage===work.stage);
 if(b.hidden===here)b.hidden=!here;paintPhotos(here&&work,list);if(!here)return;
 const row=room.mine(work.key),text=sending?'Здаємо…':!row?'Здати':row.edited?'Здати ще раз':'✓ Здано';b.key=work.key;
 if(b.disabled!==sending)b.disabled=sending;b.toggleAttribute('data-done',text==='✓ Здано');
 if(b.textContent!==text){b.textContent=text;b.title=text==='✓ Здано'?'Учитель знає, що домашнє готове':'Повідомити вчителю, що домашнє готове'}
}
// The pupil adds photos of the notebook next to «Здати». The teacher opens those of the page in front of them.
function paintPhotos(work,list){
 const b=pageRow.querySelector('#mb-homework-photo'),room=window.mbRoomPhotos,page=list[api.page];if(!room||!window.mbNotebook||!page)return;
 b.items=api.owner()?room.of([...page.blocks.map(x=>workKey(page.title,x)),workKey(page.title)]):null;b.key=work?work.key:'';
 const n=b.items?b.items.length:work?room.mine(work.key).length:0,shown=b.items?n>0:!!work,text='📷 '+(n||'Фото');
 if(b.hidden===shown)b.hidden=!shown;if(b.textContent!==text)b.textContent=text;
 const title=b.items?'Відкрити фото із зошита: '+n:'Фото із зошита для вчителя'+(n?': '+n:'');if(b.title!==title){b.title=title;b.setAttribute('aria-label',title)}
}
function openPhotos(){
 const b=pageRow.querySelector('#mb-homework-photo'),key=b.key,room=window.mbRoomPhotos;
 if(b.items){if(b.items.length)window.mbNotebook.view(b.items);return}
 window.mbNotebook.edit(room.mine(key),(action,data)=>room.ask(action,key,data),()=>!!window.mbRoomWork?.mine(key));
}
async function handIn(){
 const b=pageRow.querySelector('#mb-homework-done'),key=b.key,room=window.mbRoomWork,row=room?.mine(key);if(sending||!room)return;
 if(row&&!row.edited){room.say('Домашнє здано '+new Date(row.at).toLocaleString('uk-UA',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})+'. Якщо щось зміните, зможете здати ще раз.');return}
 sending=true;refresh();
 try{
  // Nothing written may be a slip of the finger, and the teacher would get a message for nothing.
  if(!row&&window.mbRoomAccess?.().canEdit&&!api.hasWork()&&!window.mbRoomPhotos?.mine(key).length&&!await window.mbDialogs.confirm('На дошці ще немає вашого розв’язання. Усе одно здати?'))return;
  await room.submit(key);room.say('Домашнє здано. Учитель отримає сповіщення.');
 }catch(e){room.say(e?.code===409?'Учитель змінив або закрив це завдання.':e?.code===503||!e?.code&&e?.name!=='Error'?'Не вдалося здати. Перевірте інтернет і спробуйте ще раз.':e?.message||'Не вдалося здати. Спробуйте ще раз.')}
 finally{sending=false;refresh()}
}
// The teacher goes to what was handed in, wherever it is on the board now.
window.mbShowWork=key=>{
 const list=api.list();
 for(let i=0;i<list.length;i++){
  const block=list[i].blocks.find(b=>b&&workKey(list[i].title,b)===key);if(!block&&workKey(list[i].title)!==key)continue;
  if(i!==api.page&&!api.openPage(i))return false;
  const now=block&&blocksOf(api.list()[i]).find(b=>workKey(list[i].title,b)===key);if(now)showBlock(now);window.mbRoomTouch?.();return true;
 }
 return false;
};
function goHomework(){
 const work=homework(api.list());if(!work)return;
 if(window.mbRoomOwnStep&&!window.mbRoomOwnStep()){api.say('Під час пояснення сторінку гортає вчитель.');return}
 if(work.i!==api.page&&!api.openPage(work.i))return;
 const block=blocksOf(api.list()[work.i]).reverse().find(b=>work.stage?b.stage===work.stage:b.name===work.name);
 if(block)showBlock(block);window.mbRoomTouch?.();
}
function pageTab(i){
 const open=$('button',{type:'button'}),remove=$('button',{type:'button',className:'mb709-close',textContent:'×',title:'Видалити сторінку'}),item=$('div',{className:'mb709-tab'},open,remove);
 open.setAttribute('role','tab');open.dataset.page=i;
 open.onclick=()=>{
  if(i===api.page)return;
  if(window.mbRoomOwnStep&&!window.mbRoomOwnStep()){api.say('Під час пояснення сторінку гортає вчитель.');return}
  if(api.openPage(i))window.mbRoomTouch?.();
 };
 open.ondblclick=()=>renamePage(i,item,open);
 open.onkeydown=e=>{if(e.key==='F2'){e.preventDefault();e.stopPropagation();renamePage(i,item,open)}};
 remove.onclick=async()=>{if(i===api.page&&await api.deletePage())window.mbRoomTouch?.()};
 return item;
}
function renamePage(i,item,open){
 const page=api.list()[i];if(!page||item.querySelector('input'))return;
 if(window.mbPupil&&(page.closed||page.locked)){api.say('Назву цієї сторінки змінює вчитель.');return}
 const field=$('input',{type:'text',className:'mb709-name-edit',value:page.title,maxLength:70});field.setAttribute('aria-label','Назва сторінки');
 let done=false;
 const finish=(keep,focus)=>{
  if(done)return;done=true;const title=field.value.trim();field.replaceWith(open);
  // While the name was being written, pages from others could not come in, but the plan of the lesson is checked all the same.
  if(keep&&title&&title!==page.title&&api.list()[i]?.title===page.title&&api.rename(i,title))window.mbRoomTouch?.();
  if(focus)open.focus({preventScroll:true});refresh();
 };
 field.onblur=()=>finish(true);
 field.onkeydown=e=>{e.stopPropagation();if(e.isComposing)return;if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();finish(e.key==='Enter',true)}};
 for(const type of ['keyup','click','dblclick'])field.addEventListener(type,e=>e.stopPropagation());
 open.replaceWith(field);field.focus({preventScroll:true});field.select();item.scrollIntoView({block:'nearest',inline:'nearest'});
}

function paint(){
 queued=0;
 // A dialog or a presentation has its own rules for what is shown.
 const pill=document.getElementById('mb18-page-pill'),list=api.list(),page=list[api.page];if(!page)return;
 if(pill&&!launch){
  launch=$('button',{type:'button',innerHTML:icon(LIST)});launch.id='mb-page-blocks';launch.dataset.mbPages='';launch.setAttribute('aria-expanded','false');
  launch.onclick=toggleMenu;pill.querySelector('[data-mb18-next]').after(launch);
  for(const [delta,word,path] of [[-1,'Попередній',UP],[1,'Наступний',DOWN]]){
   const b=$('button',{type:'button',innerHTML:icon(path)});b.dataset.mbPages='';b.dataset.step=delta;b.onclick=()=>stepBlock(delta);
   steps.push({b,delta,word});
  }
  placeSteps();
 }
 if(launch){
  const owner=api.owner(),label=owner?'Блоки сторінки й доступ учня':'Блоки сторінки';
  launch.hidden=!owner&&(page.closed||!blocksOf(page).length);launch.style.display=launch.hidden?'none':'';
  if(launch.title!==label){launch.title=label;launch.setAttribute('aria-label',label)}
 }
 paintPageTabs(list);paintState(page);paintStages(page);paintCards(list);paintMenu();paintCarryList();paintHidden();paintGather();if(launch)paintSteps();
}
const refresh=()=>{if(!queued)queued=requestAnimationFrame(paint)};
window.addEventListener('mb-pages',refresh);
document.addEventListener('close',refresh,true);
new MutationObserver(refresh).observe(document.getElementById('pg')||wrap,{childList:true,characterData:true,subtree:true});
new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
for(const ms of [0,800,2000])setTimeout(refresh,ms);
})();
