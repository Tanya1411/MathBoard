// Pages of the lesson and pupils: closed pages, pages with a protected task, and named blocks for quick turning.
// The marks live in the lesson plan of the board; on a shared board the server enforces them (room-worker/pages.mjs).
(()=>{'use strict';
const api=window.mbBoardPages,wrap=document.getElementById('wrap');if(!api||!wrap)return;
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(x=>x!=null));return el};
const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
const LOCK='M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',LIST='M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',CROSS='M7 7l10 10M17 7L7 17',UP='M6 15l6-6 6 6',DOWN='M6 9l6 6 6-6',SHUT='M4 12c2-4 5-6 8-6s6 2 8 6c-2 4-5 6-8 6s-6-2-8-6zM5 5l14 14',EYE='M4 12c2-4 5-6 8-6s6 2 8 6c-2 4-5 6-8 6s-6-2-8-6zM12 9.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5z';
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
#mb-page-menu .row>:first-child{flex:1;min-width:0}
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
#mb-page-state[data-kind=closed]{background:var(--mm-fill,#654db5);color:#fff}
#mb-page-state[data-kind=look]{background:#ffe27a;color:#211b0e;border-color:#dec150}
#mb-page-state :is([data-look],[data-back]){background:transparent;color:inherit;border:1px solid currentColor}
#mb-page-state [data-open]{background:#fff;color:#33246f}
#mb-page-shut{position:absolute;z-index:16;inset:0;box-sizing:border-box;border:5px solid #7c63d1;border-radius:inherit;pointer-events:none}
body:is(.lesson-presenting,.mb939-classroom,.mb128-student-mode) :is(#mb-page-state,#mb-page-shut,#mb-page-menu,#mb-block-steps,.mb-page-lock){display:none!important}
body:has(#mb-page-menu) :is(#mb-room-access,#mb311-sync-badge,#mb-room-places,#mb-room-participant){visibility:hidden}
#mb-page-menu .go[aria-current]{border-color:var(--accent);color:var(--accent)}
#mb-block-steps{position:absolute;z-index:18;right:6px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px}
#mb-block-steps button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);box-shadow:0 3px 12px #0003;cursor:pointer}
#mb-block-steps button:disabled{opacity:.4}
#mb-teacher-only{position:absolute;z-index:16;inset:0;overflow:hidden;pointer-events:none;border-radius:inherit}
#mb-teacher-only>div{position:absolute;left:0;top:0;box-sizing:border-box;border:2px dashed #7c63d1;border-radius:8px}
#mb-teacher-only button{position:absolute;left:-2px;bottom:calc(100% + 4px);display:flex;align-items:center;gap:6px;min-height:32px;padding:4px 10px;border:0;border-radius:8px;background:var(--mm-fill,#654db5);color:#fff;font:700 13px system-ui,sans-serif;white-space:nowrap;cursor:pointer;pointer-events:auto}
#mb-teacher-only .below button{bottom:auto;top:calc(100% + 4px)}
#mb-teacher-only .left button{left:auto;right:-2px}
@media(pointer:coarse){#mb-teacher-only button{min-height:40px}}
@media(max-width:700px){#mb-page-menu{right:6px;bottom:54px}#mb-page-state button{padding:6px 9px;white-space:nowrap}#mb-page-state{left:8px;transform:none;gap:6px;max-width:calc(100% - 66px)}}
@media(max-height:480px){#mb-page-menu{bottom:60px;max-height:calc(100% - 66px)}}
@media(max-width:480px){#mb-page-menu{bottom:98px}#mb-page-state{font-size:12px}}
`}));

const good=b=>b&&typeof b.name==='string'&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>=1&&b.h>=1;
const blocksOf=page=>page.blocks.filter(good).slice(0,MOST);
const steps=[],lastBlock=new Map();
let frames=null,placing=0;
let state=null,cover=null,menu=null,launch=null,renaming=-1,queued=0,drawn='';

function mark(changes){
 if(!api.mark(changes)){api.say('Завершіть поточну дію та спробуйте ще раз.');return false}
 window.mbRoomTouch?.();return true;
}
const setClosed=(i,closed)=>{if(mark([[i,{closed}]]))api.say(closed?'Сторінку закрито: учень бачить лише її назву.':'Сторінку відкрито для учня.')};

// The teacher may look at the board as a pupil sees it. Any other action brings the usual board back.
let looking=false;
const pupilEyes=()=>!!window.mbPupil||looking;
function look(on){
 if(on===looking)return;
 if(on){closeMenu();if(!api.look(true)){api.say('Завершіть поточну дію та спробуйте ще раз.');return}looking=true}
 else{looking=false;api.look(false)}
 paint();
}
const LOOK_KEEPS='#mb-page-state,#mb18-page-pill,#mb-block-steps,#mb-page-menu,#view-controls,.page-cards';
for(const type of ['pointerdown','dblclick','contextmenu','keydown','paste','drop'])window.addEventListener(type,e=>{
 if(!looking)return;
 const el=e.target?.closest?.bind(e.target);
 if(type==='pointerdown'){if(el&&!el('#c')&&!el('#mb-page-closed')&&(!el(LOOK_KEEPS)||el('[data-mb18-bg],[data-mb18-add],.mb1702-page-delete')))look(false);return}
 if(type==='keydown'&&(e.key==='Tab'||el?.(LOOK_KEEPS)&&['Enter',' '].includes(e.key)))return;
 e.preventDefault();e.stopImmediatePropagation();if(type==='keydown'&&e.key==='Escape')look(false);
},true);
// The strip of a page tells the teacher whether pupils see it; under the cover a pupil reads why the page is empty.
function paintState(page){
 const owner=api.owner(),closedForMe=pupilEyes()&&page.closed;
 // Without pupils and without anything hidden there is nothing to tell.
 if(owner&&(api.shared||api.list().some(p=>p.closed||p.hidden))){
  const kind=looking?'look':page.closed?'closed':page.hidden?'partly':'open';
  if(!state){state=$('div',{id:'mb-page-state'});state.setAttribute('role','status');wrap.append(state)}
  if(state.dataset.kind!==kind){
   state.dataset.kind=kind;
   const button=(text,name,title,run)=>{const b=$('button',{type:'button',textContent:text,title});b.dataset[name]='';b.onclick=run;return b};
   state.innerHTML=icon(kind==='closed'?SHUT:EYE);
   state.append($('span',{textContent:{look:'Так бачить учень',closed:'Учень не бачить',partly:'Учень бачить, крім прихованого',open:'Учень бачить'}[kind]}));
   if(kind==='closed')state.append(button('Відкрити','open','Відкрити сторінку для учня',()=>setClosed(api.page,false)));
   state.append(looking?button('Повернутися','back','Повернутися до своєї дошки',()=>look(false)):button('Очима учня','look','Подивитися на дошку так, як її бачить учень',()=>look(true)));
  }
 }else{state?.remove();state=null}
 const shut=document.getElementById('mb-page-shut');
 if(owner&&page.closed&&!looking){if(!shut)wrap.append($('div',{id:'mb-page-shut'}))}else shut?.remove();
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
function paintCards(list){
 const owner=api.owner()&&!looking;
 list.forEach((page,i)=>{
  const card=api.card(i);if(!card)return;
  let b=card.querySelector('.mb-page-lock');
  if(!owner&&!page.closed){b?.remove();delete card.dataset.closed;return}
  if(!b){
   b=$('button',{type:'button',className:'mb-page-lock'});
   b.onclick=e=>{
    e.stopPropagation();
    const at=api.list().findIndex((_,k)=>api.card(k)===card);if(at>=0)setClosed(at,!api.list()[at].closed);
   };
   b.ondblclick=e=>e.stopPropagation();
   card.insertBefore(b,card.querySelector('.mb1702-page-delete'));
  }
  const label=owner?(page.closed?'Учень не бачить. Відкрити':'Учень бачить. Закрити'):'Урок відкриє вчитель';
  if(b.title!==label||b.dataset.closed!==String(page.closed)){
   b.dataset.closed=String(page.closed);b.title=label;b.setAttribute('aria-label',label+': '+page.title);b.innerHTML=icon(owner?page.closed?SHUT:EYE:LOCK);
  }
  b.disabled=!owner;
  if(page.closed)card.dataset.closed='';else delete card.dataset.closed;
  if(page.closed)card.querySelector('.page-card-count').textContent='Закрито';
 });
}

// The block a person is at: the one under the middle of the screen, else the one they opened last on this page.
function blockAt(blocks){
 const v=api.screen(),last=lastBlock.get(api.page)??-1,holds=b=>b&&v&&v.x>=b.x&&v.x<=b.x+b.w&&v.y>=b.y&&v.y<=b.y+b.h;
 if(holds(blocks[last]))return last;
 const here=blocks.findIndex(holds);return here>=0?here:Math.min(last,blocks.length-1);
}
function stepBlock(delta){
 const blocks=blocksOf(api.list()[api.page]),to=blockAt(blocks)+delta;
 if(to<0||to>=blocks.length)return;
 if(showBlock(blocks[to],false))api.say('Блок '+(to+1)+' з '+blocks.length+': '+blocks[to].name);
}
// On a phone the bar of pages has no room for two more buttons, so they stand at the edge of the board.
const narrow=matchMedia('(max-width:700px)');let side=null;
function placeSteps(){
 const [back,ahead]=steps.map(s=>s.b);
 if(narrow.matches){if(!side){side=$('div',{id:'mb-block-steps'});wrap.append(side)}side.append(back,ahead)}
 else{launch.before(back);launch.after(ahead);side?.remove();side=null}
}
narrow.addEventListener('change',()=>{if(launch)placeSteps()});
function paintSteps(){
 const page=api.list()[api.page],blocks=page.closed&&pupilEyes()?[]:blocksOf(page),at=blocks.length?blockAt(blocks):-1;
 for(const {b,delta,word} of steps){
  const next=blocks[at+delta];
  b.hidden=!blocks.length;b.style.display=b.hidden?'none':'';b.disabled=!next;
  const label=word+' блок'+(next?': '+next.name:'');if(b.title!==label){b.title=label;b.setAttribute('aria-label',label)}
 }
 menu?.querySelectorAll('.go').forEach((b,k)=>{if(k===at)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});
}
// Frames around answers and hints that pupils do not see, each with its button.
function paintHidden(){
 const places=api.hiddenPlaces();
 if(!places.length){frames?.remove();frames=null;return}
 if(!frames){frames=$('div',{id:'mb-teacher-only'});wrap.append(frames)}
 const old=new Map([...frames.children].map(el=>[el.dataset.key,el])),W=wrap.clientWidth,PAD=6;
 for(const p of places){
  let el=old.get(p.key);old.delete(p.key);
  if(!el){
   el=$('div');el.dataset.key=p.key;
   const b=$('button',{type:'button',innerHTML:icon(EYE),title:'Учень цього не бачить'});b.append('Показати учневі');
   b.onclick=()=>{if(api.reveal(new Set([p.key])))window.mbRoomTouch?.()};
   el.append(b);frames.append(el);
  }
  el.style.transform=`translate(${p.x-PAD}px,${p.y-PAD}px)`;el.style.width=p.w+2*PAD+'px';el.style.height=p.h+2*PAD+'px';
  el.classList.toggle('below',p.y<48);el.classList.toggle('left',p.x+170>W);
 }
 for(const el of old.values())el.remove();
}
window.mbBoardPagesDrawn=()=>{if(!placing)placing=requestAnimationFrame(()=>{placing=0;paintHidden();if(launch)paintSteps()})};

function showBlock(block,close=true){
 if(window.mbRoomOwnStep&&!window.mbRoomOwnStep()){api.say('Під час пояснення сторінку гортає вчитель.');return false}
 lastBlock.set(api.page,blocksOf(api.list()[api.page]).findIndex(b=>b.name===block.name&&b.x===block.x&&b.y===block.y));
 const shown=api.showBlock(block);window.mbRoomTouch?.();
 if(close&&(innerWidth<=700||pupilEyes()))closeMenu();
 return shown;
}
function closeMenu(){
 if(!menu)return;
 const kept=menu;menu=null;renaming=-1;kept.remove();launch?.setAttribute('aria-expanded','false');
}
function addBlock(){
 const i=api.page,blocks=blocksOf(api.list()[i]),v=api.screen();if(!v)return;
 if(blocks.length>=MOST){api.say('На сторінці може бути до '+MOST+' блоків.');return}
 const taken=new Set(blocks.map(b=>b.name)),name=NAMES.find(n=>!taken.has(n))||'Блок '+(blocks.length+1);
 // The visible part of the board is given by its centre.
 renaming=blocks.length;
 if(!api.setBlocks(i,[...blocks,{name,x:Math.round(v.x-v.w/2),y:Math.round(v.y-v.h/2),w:Math.max(1,Math.round(v.w)),h:Math.max(1,Math.round(v.h))}]))renaming=-1;
 paintMenu();window.mbRoomTouch?.();
}
function blockRow(block,k,owner,i){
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
 return $('div',{className:'row'},go,edit,drop);
}
function check(text,on,change){
 const box=$('input',{type:'checkbox',checked:on}),label=$('label',{},box,$('span',{textContent:text}));
 // A field in focus means unfinished writing for the board.
 box.onchange=()=>{box.blur();if(!change(box.checked))box.checked=!box.checked};
 return label;
}
function paintMenu(){
 if(!menu)return;
 const list=api.list(),i=api.page,page=list[i],owner=api.owner()&&!looking,blocks=blocksOf(page);
 if(!owner&&(!blocks.length||page.closed)){closeMenu();return}
 // Somebody else's change must not take away the field with a half-written name.
 if(menu.contains(document.activeElement)&&document.activeElement.type==='text'&&menu.dataset.page===String(i))return;
 // The board repaints often. Buttons replaced for no reason would lose a press that is under way.
 const now=JSON.stringify([i,page.title,owner,page.closed,page.locked,blocks,renaming,list.map(p=>p.closed),owner&&api.pupilWork().size>0]);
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
  if(api.pupilWork().size){
   const clear=$('button',{type:'button',textContent:'Очистити роботу учня'});clear.dataset.all='';clear.dataset.clear='';
   clear.onclick=async()=>{if(await api.clearPupilWork())window.mbRoomTouch?.()};menu.append(clear);
  }
  menu.append(document.createElement('hr'));
 }
 const rows=$('div',{className:'list'},...blocks.map((b,k)=>blockRow(b,k,owner,i)));
 menu.append(rows);if(!owner){rows.scrollTop=scrolled;return}
 if(!blocks.length)menu.append($('p',{textContent:'Блок запам’ятовує частину сторінки, щоб швидко до неї повертатися: «Розминка», «Правило», «Разом».'}));
 const add=$('button',{type:'button',textContent:'+ Блок із того, що на екрані'});add.dataset.add='';add.onclick=addBlock;
 menu.append(add);
 // Only now does the list have its final height.
 rows.scrollTop=scrolled;
}
function toggleMenu(){
 if(menu){closeMenu();return}
 menu=$('section',{id:'mb-page-menu'});wrap.append(menu);launch.setAttribute('aria-expanded','true');paintMenu();
}
document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target)&&!launch?.contains(e.target)&&(window.mbPupil||e.target.closest?.('canvas,dialog,.bar')))closeMenu()},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu&&!e.defaultPrevented){closeMenu();launch?.focus({preventScroll:true})}});

function paint(){
 queued=0;
 // A dialog or a presentation has its own rules for what is shown.
 if(looking&&!api.owner()){look(false);return}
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
  const owner=api.owner()&&!looking,label=owner?'Блоки сторінки й доступ учня':'Блоки сторінки';
  launch.hidden=!owner&&(page.closed||!blocksOf(page).length);launch.style.display=launch.hidden?'none':'';
  if(launch.title!==label){launch.title=label;launch.setAttribute('aria-label',label)}
 }
 paintState(page);paintCards(list);paintMenu();paintHidden();if(launch)paintSteps();
}
const refresh=()=>{if(!queued)queued=requestAnimationFrame(paint)};
window.addEventListener('mb-pages',refresh);
document.addEventListener('close',refresh,true);
new MutationObserver(refresh).observe(document.getElementById('pg')||wrap,{childList:true,characterData:true,subtree:true});
new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
for(const ms of [0,800,2000])setTimeout(refresh,ms);
})();
