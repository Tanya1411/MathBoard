/* Flash cards: a pupil sees one side of a formula, recalls the other one and turns the card.
   The formulas are the rows of the reference cards in ref-cards.js. The progress stays in this browser.
   A pupil's own link or their lasting board also keeps it on the server, where the teacher sees it. */
(function(root){
'use strict';
const lib=typeof module==='object'&&module.exports?require('./ref-cards.js'):root.mbRefCards;
const MEMORY='mb-flash-cards-v1',ROUND=12,DAILY=5,KNOWN=3;
// How many turns later a card returns: after a mistake, then after each right answer.
const GAPS=[3,5,10,20];

// Seen from the right, these have more than one answer: a = …, 1 = …, a/b = …, a − b = …, x = …
const ONE_WAY=['a^0','a^1','{ac|bc}','(√a)^2','(√a−√b)(√a+√b)','x'];
// A card is remembered by its formula, so the order of the rows may change.
const cards=(topic,back)=>lib.find(topic).rows.map(([name,text,key])=>{
 const at=text.indexOf('='),left=text.slice(0,at),right=text.slice(at+1),id=key||left;
 return back?{id:'r:'+id,name,front:right,back:left}:{id,name,front:left,back:right};
}).filter(card=>!back||!ONE_WAY.includes(card.back));
const topics={'short-multiplication':'Скорочене множення',fractions:'Дроби',powers:'Степені',roots:'Корені',quadratics:'Квадратні рівняння'};
const decks=Object.fromEntries(Object.keys(topics).map(topic=>[topic,{direct:cards(topic,false),reverse:cards(topic,true)}]));
const all=Object.values(decks).flatMap(deck=>[...deck.direct,...deck.reverse]);
const byId=new Map(all.map(card=>[card.id,card]));
// `at` is the moment of the last answer, `n` and `miss` count the answers and the mistakes; `gone` holds cards started anew.
const fresh=()=>({turn:0,last:'',cards:{},gone:{}});
const count=(v,max=1e9)=>Number.isInteger(v)&&v>=0&&v<=max;
function clean(raw){
 const out=fresh();if(!raw||typeof raw!=='object')return out;
 if(count(raw.turn))out.turn=raw.turn;
 if(typeof raw.last==='string')out.last=raw.last;
 for(const card of all){
  const c=raw.cards?.[card.id];if(c&&count(c.level,KNOWN)&&count(c.due)){
   const n=count(c.n)?c.n:0;out.cards[card.id]={level:c.level,due:Math.min(c.due,out.turn+GAPS[KNOWN]),at:count(c.at,1e15)?c.at:0,n,miss:count(c.miss,n)?c.miss:0};
  }else if(count(raw.gone?.[card.id],1e15))out.gone[card.id]=raw.gone[card.id];
 }
 return out;
}
// Cards whose turn has come, then new ones, then the one that waits least. Never the same card twice in a row.
function next(deck,state){
 const list=deck.filter(card=>card.id!==state.last),known=card=>state.cards[card.id];
 const waiting=list.filter(known).sort((a,b)=>known(a).due-known(b).due);
 return waiting[0]&&known(waiting[0]).due<=state.turn+1?waiting[0]:list.find(card=>!known(card))||waiting[0];
}
function answer(state,id,right,now=Date.now()){
 const c=state.cards[id],turn=state.turn+1,level=!right?0:c?Math.min(KNOWN,c.level+1):2;
 return {turn,last:id,cards:{...state.cards,[id]:{level,due:turn+GAPS[level],at:Math.max(now,atOf(state,id)+1),n:(c?.n||0)+1,miss:(c?.miss||0)+(right?0:1)}},gone:state.gone};
}
const atOf=(state,id)=>state.cards[id]?.at??state.gone[id]??-1;
function restart(state,deck,now=Date.now()){
 const out={...state,cards:{...state.cards},gone:{...state.gone}};
 for(const {id} of deck)if(out.cards[id]){out.gone[id]=Math.max(now,atOf(state,id)+1);delete out.cards[id]}
 return out;
}

/* Between devices a card travels as [level, turns to wait, at, n, miss]; level −1 means that it was started anew.
   The turns are counted on each device apart, so only the wait has a meaning elsewhere. */
function records(raw,now){
 const out={};if(!raw||typeof raw!=='object')return out;
 for(const {id} of all){
  const r=Object.hasOwn(raw,id)?raw[id]:null;if(!Array.isArray(r)||r.length!==5||!r.every(Number.isSafeInteger))continue;
  const [level,wait,at,n,miss]=r;if(level<-1||level>KNOWN||at<0||n<0||miss<0||miss>n)continue;
  // On the server `now` holds back a clock that runs ahead, or it would win for ever.
  out[id]=[level,Math.max(0,Math.min(wait,GAPS[KNOWN])),Math.min(at,now),n,miss];
 }
 return out;
}
// The later answer wins; of two at the same moment, the one after more answers.
const later=(a,b)=>b[2]>a[2]||b[2]===a[2]&&b[3]>a[3];
function merge(a,b){const out={...a};for(const [id,r] of Object.entries(b))if(!out[id]||later(out[id],r))out[id]=r;return out}
const pack=state=>Object.fromEntries([...Object.entries(state.gone).map(([id,at])=>[id,[-1,0,at,0,0]]),...Object.entries(state.cards).map(([id,c])=>[id,[c.level,Math.max(0,c.due-state.turn),c.at,c.n,c.miss]])]);
function adopt(state,raw){
 const mine=pack(state),out={...state,cards:{...state.cards},gone:{...state.gone}};
 for(const [id,r] of Object.entries(records(raw,Infinity))){
  if(mine[id]&&!later(mine[id],r))continue;
  const [level,wait,at,n,miss]=r;delete out.cards[id];delete out.gone[id];
  if(level<0)out.gone[id]=at;else out.cards[id]={level,due:state.turn+wait,at,n,miss};
 }
 return out;
}
/* What the teacher sees: every formula once. It is confused while the last answers on either side were not yet
   right twice after a mistake, and known when every side that was practised is known. */
function overview(raw){
 const got=records(raw,Infinity),seen=Object.values(got).filter(r=>r[0]>=0);
 return {at:Math.max(0,...seen.map(r=>r[2])),topics:Object.entries(decks).map(([topic,{direct}])=>{
  const out={topic,title:topics[topic],known:[],learning:[],confused:[],unseen:[]};
  for(const card of direct){
   const sides=[['direct',got[card.id]],['reverse',byId.has('r:'+card.id)&&got['r:'+card.id]]].filter(([,r])=>r&&r[0]>=0),bad=sides.filter(([,r])=>r[0]<2);
   const sum=i=>sides.reduce((n,[,r])=>n+r[i],0),row={name:card.name,text:card.front+'='+card.back,n:sum(3),miss:sum(4),sides:bad.map(([side])=>side)};
   out[!sides.length?'unseen':bad.length?'confused':sides.every(([,r])=>r[0]===KNOWN)?'known':'learning'].push(row);
  }
  return out;
 })};
}
/* The few cards of one day, from the same records. First the formulas that had mistakes and are not known yet, the worst
   and the longest forgotten ones before the others; then practised ones that waited longest. Nothing new is asked, and
   without such mistakes there is nothing to send. Only one side of a formula is taken, because it gives the other away.
   Answers since `since` belong to this very set, so a page that is opened again goes on. */
function daily(raw,since=Infinity){
 const got=records(raw,Infinity),formulaOf=id=>id.replace(/^r:/,''),used=new Set(),rows=[];
 for(const card of all){
  const r=got[card.id];if(!r||r[0]<0)continue;
  if(r[2]>=since)used.add(formulaOf(card.id));else rows.push({card,level:r[0],at:r[2],weak:r[0]<KNOWN&&r[4]>0});
 }
 if(!used.size&&!rows.some(row=>row.weak))return [];
 const out=[];rows.sort((a,b)=>b.weak-a.weak||(a.weak?a.level-b.level:0)||a.at-b.at);
 for(const {card} of rows){const id=formulaOf(card.id);if(used.size>=DAILY)break;if(!used.has(id)){used.add(id);out.push(card)}}
 return out;
}
const learned=(deck,state)=>deck.filter(card=>state.cards[card.id]?.level===KNOWN).length;
const api={topics,decks,fresh,clean,next,answer,restart,learned,records,merge,pack,adopt,overview,daily,ROUND};
if(typeof module==='object'&&module.exports){module.exports=api;return}

const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(Boolean));return el};
// The sign of a root stretches to the height of what is under it.
function radical(){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 10 20');svg.setAttribute('preserveAspectRatio','none');path.setAttribute('d','M0 12.5 2.2 11 5.4 19.5 10 0');svg.append(path);return svg;
}
// The tree of a formula from ref-cards.js; signs in a power stand close to the letters.
function paint(tree,tight){
 return tree.flatMap(n=>{
  if(n.t==='f')return [$('span',{className:'mbfc-frac'},...n.s.map(part=>$('span',{},...paint(part,tight))))];
  if(n.t==='r')return [$('span',{className:'mbfc-root'},radical(),...paint(n.s[0],tight))];
  if(n.t==='pa')return [$('span',{className:'mbfc-tall',textContent:'('}),...paint(n.s[0],tight),$('span',{className:'mbfc-tall',textContent:')'})];
  if(n.t==='pw')return [...paint(n.s[0],tight),$('sup',{},...paint(n.s[1],true))];
  if(n.t==='up')return [$('sup',{className:'mbfc-high'},...paint(n.s[0],true))];
  if(/[a-z]/i.test(n.v))return [$('i',{textContent:n.v})];
  return [n.v==='‒'?'−':!tight&&/[+−±=:]/.test(n.v)?' '+n.v+' ':n.v];
 });
}
const spoken=text=>text.replace(/√(\{[^{}]*\})/g,'√($1)').replace(/\^2/g,'²').replace(/\^3/g,'³').replace(/\^\{([^{}]*)\}/g,' у степені ($1)').replace(/\^(\w)/g,' у степені $1').replace(/\{([^{}|]*)\|([^{}|]*)\}/g,'($1)/($2)').replace(/\|([^|]*)\|/g,'модуль $1').replace(/√/g,' корінь із ').replace(/\[/g,'(').replace(/\]/g,')').replace(/[+−±=]/g,' $& ').replace(/ {2,}/g,' ').trim();
function formula(text,className){
 const el=$('span',{className},...paint(lib.parse(text)));el.setAttribute('role','img');el.setAttribute('aria-label',spoken(text));return el;
}
const css=`
.mbfc{display:grid;gap:12px;color:var(--ink);font:16px/1.4 system-ui,sans-serif}
.mbfc p{margin:0}
.mbfc button{min-height:46px;height:auto;padding:8px 12px;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:600 16px/1.25 system-ui,sans-serif;cursor:pointer}
.mbfc .mbfc-ways,.mbfc .mbfc-marks{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.mbfc :is(.mbfc-ways,.mbfc-topics) [aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.mbfc .mbfc-card{display:grid;align-content:center;justify-items:center;gap:14px;width:100%;min-height:230px;padding:18px 12px;border:1px solid #cbd5e1;border-radius:16px;background:#fff;color:#0f172a;text-align:center;box-shadow:0 4px 16px #0002;animation:mbfc-in .18s}
.mbfc .mbfc-card.turned{animation:mbfc-turn .28s}
.mbfc .mbfc-card:focus{outline:0}
.mbfc .mbfc-name{color:#1d4ed8;font-weight:700}
.mbfc .mbfc-front,.mbfc .mbfc-back{font:500 clamp(23px,7vw,36px)/1.35 Cambria,"Times New Roman",serif}
.mbfc .mbfc-back{color:#15803d}
.mbfc .turned .mbfc-front{font-size:clamp(19px,5.5vw,26px)}
.mbfc sup{font-size:.65em;line-height:0}
.mbfc .mbfc-frac{display:inline-flex;flex-direction:column;vertical-align:middle;margin:0 .12em;line-height:1.25;text-align:center}
.mbfc .mbfc-frac>span{padding:0 .15em;white-space:nowrap}
.mbfc .mbfc-frac>span:first-child{border-bottom:.06em solid}
.mbfc .mbfc-root{position:relative;display:inline-block;margin:0 .06em;padding:.1em .1em 0 .55em;line-height:1.15;white-space:nowrap}
.mbfc .mbfc-root::after{content:"";position:absolute;inset:0 0 auto .5em;border-top:.06em solid}
.mbfc .mbfc-root svg{position:absolute;left:0;top:0;width:.52em;max-width:none;height:100%;overflow:visible;color:inherit}
.mbfc .mbfc-root path{fill:none;stroke:currentColor;stroke-width:.06em;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.mbfc .mbfc-frac>span:last-child>.mbfc-root{margin-top:.14em}
.mbfc .mbfc-tall{display:inline-block;transform:scaleY(2);vertical-align:middle;line-height:1}
.mbfc .mbfc-high{vertical-align:1.7em}
.mbfc .mbfc-topics{display:flex;flex-wrap:wrap;gap:8px}
.mbfc .mbfc-topics button{flex:1 1 auto;padding:6px 12px;font-size:15px}
.mbfc small{color:#475569;font-size:15px;font-weight:400}
.mbfc .mbfc-marks button{min-height:54px}
.mbfc .mbfc-seen{font-size:14px;opacity:.85}
.mbfc .mbfc-no{border-color:#b91c1c;background:#fff;color:#b91c1c}
.mbfc .mbfc-yes{border-color:#15803d;background:#15803d;color:#fff}
.mbfc .mbfc-main{border-color:var(--mm-fill,var(--accent));background:var(--mm-fill,var(--accent));color:var(--on,#fff)}
.mbfc .mbfc-end{display:grid;gap:12px}
.mbfc .mbfc-end ul{display:grid;gap:8px;margin:0;padding:12px;border-radius:12px;background:#fff;color:#15803d;list-style:none;font:500 clamp(17px,4.8vw,22px)/1.35 Cambria,"Times New Roman",serif}
.mbfc [hidden]{display:none!important}
.mbfc .mbfc-link{border:0;background:none;color:var(--accent);font-weight:500}
.mbfc :focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@keyframes mbfc-in{from{opacity:0}}
@keyframes mbfc-turn{from{transform:perspective(900px) rotateX(80deg)}}
@media(prefers-reduced-motion:reduce){.mbfc .mbfc-card,.mbfc .mbfc-card.turned{animation:none}}
#mb-flash-cards{width:min(520px,94vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:12px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink)}
#mb-flash-cards::backdrop{background:#0006}
#mb-flash-cards header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
#mb-flash-cards h2{margin:0;font:700 18px/1.3 system-ui,sans-serif}
#mb-flash-cards header button{width:44px;height:44px;padding:0;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}`;

/* The progress of a personal link. Only the full progress is sent, so a lost request is made good by the next one. */
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
async function exchange(key,cards,leaving){
 const r=await fetch(root.MB_ROOMS_CONFIG.endpoint+'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cards-sync',key,cards}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',keepalive:!!leaving,signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Object.assign(Error('Progress not saved'),{code:r.status});
 return (await r.json()).cards;
}
let unmount=()=>{};
const style=()=>{if(!document.getElementById('mb-flash-cards-style'))document.head.append($('style',{id:'mb-flash-cards-style',textContent:css}))};
function mount(place,{close,share,topic:asked,key='',unsaved=false,day=0}={}){
 unmount();style();
 // Each link has its own memory: brothers and sisters, or the teacher, may open theirs in the same browser.
 const memory=key?MEMORY+':'+key.slice(0,16):MEMORY;
 let state=fresh(),turned=false,way='direct',topic='short-multiplication',shown=0,wrong=new Map();
 // The cards of the day from the bot are chosen once, after the progress of other devices has come.
 let round=null,choosing=!!(key&&day);
 try{const raw=JSON.parse(localStorage.getItem(memory));state=clean(raw);if(raw?.way==='reverse')way='reverse';if(Object.hasOwn(topics,raw?.topic))topic=raw.topic}catch{}
 if(Object.hasOwn(topics,asked||''))topic=asked;
 const keep=()=>{try{localStorage.setItem(memory,JSON.stringify({...state,way,topic}))}catch{}};
 const deck=()=>decks[topic][way];
 const ways=$('div',{className:'mbfc-ways'},...[['direct','Зліва направо'],['reverse','Справа наліво']].map(([id,text])=>{
  const b=$('button',{type:'button',textContent:text,onclick:()=>{way=id;keep();start()}});b.dataset.way=id;return b;
 }));
 ways.setAttribute('role','group');ways.setAttribute('aria-label','Який бік формули показати');
 const subjects=$('div',{className:'mbfc-topics'},...Object.entries(topics).map(([id,text])=>{
  const b=$('button',{type:'button',textContent:text,onclick:()=>{topic=id;keep();start()}});b.dataset.topic=id;return b;
 }));
 subjects.setAttribute('role','group');subjects.setAttribute('aria-label','Тема карток');
 const count=$('p',{className:'mbfc-count'}),body=$('div',{className:'mbfc'});
 const view=$('div',{className:'mbfc'},subjects,ways,count,body),seen=$('p',{className:'mbfc-seen'});
 seen.setAttribute('role','status');
 const tell=text=>{if(seen.textContent!==text)seen.textContent=text};
 if(unsaved){tell('Немає зв’язку із сервером: цього разу вчитель не побачить вашого поступу.');view.append(seen)}
 let timer=0,dirty=false,dead=false,running=false;
 async function sync(leaving=false){
  clearTimeout(timer);if(!key||dead)return;
  if(running&&!leaving){dirty=true;return}
  running=true;dirty=false;
  try{
   const cards=await exchange(key,pack(state),leaving);
   state=adopt(state,cards);keep();tell('Ваш поступ бачить учитель.');
   if(choosing)return startDay();
   // Until the first card is turned, the progress from another device may choose a better one.
   if(!round&&!shown&&!turned&&view.isConnected)ask(body.contains(document.activeElement));
  }catch(e){
   if(e.code===404){dead=true;tell('Це посилання вже не діє: учитель не бачить поступу. Попросіть нове.');if(choosing)leaveDay()}
   else{dirty=true;tell('Немає зв’язку. Поступ збережено тут і буде надіслано пізніше.');if(choosing&&daily(pack(state),day).length)startDay()}
  }finally{running=false;if(dirty&&!dead&&view.isConnected)timer=setTimeout(sync,15000)}
 }
 const changed=()=>{keep();if(key){dirty=true;clearTimeout(timer);timer=setTimeout(sync,2500)}};
 if(key){
  view.append(seen);
  const leave=()=>{if(document.hidden&&dirty)void sync(true)},back=()=>{if(dirty)void sync()};
  document.addEventListener('visibilitychange',leave);root.addEventListener('online',back);
  unmount=()=>{unmount=()=>{};clearTimeout(timer);if(dirty)void sync(true);document.removeEventListener('visibilitychange',leave);root.removeEventListener('online',back)};
 }
 if(share){
  const link=$('button',{type:'button',className:'mbfc-link',textContent:'Скопіювати посилання для учня'}),said=$('p');said.setAttribute('role','status');
  link.onclick=async()=>{const url=share+'#'+topic;try{await navigator.clipboard.writeText(url);said.textContent='Посилання скопійовано. Учень відкриє картки «'+topics[topic]+'» без входу на дошку.'}catch{said.textContent=url}};
  view.append(link,said);
 }
 function tally(){if(round){count.textContent='Картки на сьогодні: '+(shown+1)+' з '+round.length;return}count.textContent='Картка '+(shown+1)+' з '+ROUND+' · добре знаю '+learned(deck(),state)+' з '+deck().length}
 function startDay(){choosing=false;round=daily(pack(state),day);if(round.length)ask();else finishDay()}
 function leaveDay(){choosing=false;round=null;subjects.hidden=ways.hidden=false;start()}
 function start(){
  shown=0;wrong=new Map();
  for(const b of ways.children)b.setAttribute('aria-pressed',String(b.dataset.way===way));
  for(const b of subjects.children)b.setAttribute('aria-pressed',String(b.dataset.topic===topic));
  ask();
 }
 function ask(focus=false){
  turned=false;const card=round?round[shown]:next(deck(),state);tally();
  const side=$('button',{type:'button',className:'mbfc-card'},!card.id.startsWith('r:')?$('span',{className:'mbfc-name',textContent:card.name}):null,formula(card.front+'=','mbfc-front'),$('small',{textContent:'Пригадайте й натисніть, щоб перевернути'}));
  side.onclick=()=>turn(card);body.replaceChildren(side);if(focus)side.focus({preventScroll:true});
 }
 function turn(card){
  turned=true;
  const side=$('div',{className:'mbfc-card turned',tabIndex:-1},$('span',{className:'mbfc-name',textContent:card.name}),formula(card.front+'=','mbfc-front'),formula(card.back,'mbfc-back'));
  const mark=right=>{state=answer(state,card.id,right);changed();if(!right)wrong.set(card.id,card);shown++;if(shown<(round?round.length:ROUND))ask(true);else if(round)finishDay();else finish()};
  const marks=$('div',{className:'mbfc-marks'},$('button',{type:'button',className:'mbfc-no',textContent:'Була помилка',onclick:()=>mark(false)}),$('button',{type:'button',className:'mbfc-yes',textContent:'Правильно',onclick:()=>mark(true)}));
  body.replaceChildren(side,marks);side.focus({preventScroll:true});
 }
 const mistakes=()=>wrong.size?$('ul',{},...[...wrong.values()].map(card=>$('li',{},formula(card.front+'='+card.back,'')))):null;
 function finishDay(){
  count.textContent='На сьогодні все';
  const more=$('button',{type:'button',className:'mbfc-main',textContent:'Вчити далі',onclick:()=>{leaveDay();body.querySelector('button').focus({preventScroll:true})}});
  body.replaceChildren($('div',{className:'mbfc-end'},$('p',{textContent:!shown?'Ці картки ви вже повторили.':wrong.size?'Ці формули варто повторити. Вони ще повернуться:':'Усі відповіді правильні!'}),mistakes(),more));
  if(shown)more.focus({preventScroll:true});
 }
 function finish(){
  const done=learned(deck(),state),all=deck().length;count.textContent='Добре знаю '+done+' з '+all;
  const again=$('button',{type:'button',className:'mbfc-main',textContent:'Ще '+ROUND+' карток',onclick:()=>{start();body.querySelector('button').focus({preventScroll:true})}});
  body.replaceChildren($('div',{className:'mbfc-end'},
   $('p',{textContent:wrong.size?'Ці формули варто повторити. Вони повертатимуться частіше:':'Усі відповіді правильні!'}),
   mistakes(),
   again,close?$('button',{type:'button',textContent:'Закрити',onclick:close}):null,
   $('button',{type:'button',className:'mbfc-link',textContent:'Почати з нуля',onclick:()=>{state=restart(state,deck());changed();start()}})));
  again.focus({preventScroll:true});
 }
 place.replaceChildren(view);
 if(choosing){subjects.hidden=ways.hidden=true;count.textContent='Картки на сьогодні';body.replaceChildren($('p',{textContent:'Завантаження…'}))}else start();
 if(key)void sync();
}

let dialog=null;
// On a lasting board the room knows whose cards these are. Any other board leaves the progress in the browser.
async function boardKey(){
 const ask=root.mbPupil&&root.mbRoomCards?.();if(!ask)return {};
 try{const key=await ask;return valid(key)?{key}:{unsaved:true}}catch{return {unsaved:true}}
}
async function open(){
 if(document.querySelector('dialog[open]'))return;
 if(!dialog){
  dialog=$('dialog',{id:'mb-flash-cards'},$('header',{},$('h2',{textContent:'Картки для запам’ятовування'}),$('button',{type:'button',textContent:'×',onclick:()=>dialog.close()})),$('div'));
  dialog.setAttribute('aria-label','Картки для запам’ятовування');dialog.querySelector('header button').setAttribute('aria-label','Закрити');
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('close',()=>unmount());
  document.body.append(dialog);
 }
 const place=dialog.lastElementChild,pupil=!!root.mbPupil;
 place.replaceChildren($('p',{textContent:'Завантаження…'}));dialog.showModal();
 const whose=pupil?await boardKey():{};if(!dialog.open)return;
 mount(place,{...whose,close:()=>dialog.close(),share:pupil?'':new URL('./kartky.html',location.origin+location.pathname).href});
 dialog.querySelector('.mbfc-card').focus({preventScroll:true});
}
root.mbFlashCards={...api,mount,open,formula(text){style();return formula(text,'mbfc')}};
const page=document.getElementById('mb-flash-page');if(page){// kartky.html#fractions opens a topic, kartky.html#u=<key> is the personal link of a pupil; &day=<minute> of the bot adds the cards of that day.
const show=()=>{const at=new URLSearchParams(location.hash.slice(1).replace(/^([a-z-]+)(?=&|$)/,'topic=$1')),key=at.get('u'),day=/^\d{1,9}$/.test(at.get('day')||'')?at.get('day')*60000:0;mount(page,{topic:at.get('topic'),key:valid(key)?key:'',day})};show();root.addEventListener('hashchange',show)}
})(typeof window==='object'?window:globalThis);
