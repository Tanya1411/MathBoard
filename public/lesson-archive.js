/* «Пройдені уроки»: a lesson of a lasting board is put away together with what the pupil wrote, and comes back when it is needed.
   The room keeps it and changes the board in the same step (room-worker/archive.mjs, mbRoomArchive in rooms.js). */
(function(root){
'use strict';
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(x=>x!=null&&x!==false));return el};
const room=()=>root.mbRoomArchive,day=at=>new Date(at).toLocaleDateString('uk-UA',{day:'numeric',month:'long',year:'numeric'});
const percent=n=>n>0&&n<.01?'менше 1 %':Math.round(n*100)+' %';
const mb=n=>n<10486?'менше 0,01 МБ':(Math.floor(n/10485.76)/100).toLocaleString('uk-UA')+' МБ';
const LESSON=10*1024,many=new Intl.PluralRules('uk-UA'),count=n=>n+' '+({one:'урок',few:'уроки'}[many.select(n)]||'уроків');
// The room that is left, in lessons like those on the board. Small pages are no lessons, and from one lesson nothing can be told.
function space(now){
 const sizes=now.pages.filter(p=>p.size>=LESSON).map(p=>p.size),free=Math.max(0,now.limit-now.used),one=sizes.reduce((n,x)=>n+x,0)/sizes.length,n=Math.floor(free/one);
 return {free,part:free/now.limit,about:sizes.length<2?'':n?'приблизно на '+count(n):'менше, ніж займає один урок'};
}
// Lessons that may leave: held, with nothing waiting for the teacher. The last one stays, because its homework is still being done.
function pastOf(now){
 const held=now.pages.map((p,i)=>({...p,i})).filter(p=>p.key&&p.held&&!p.closed),last=held.at(-1)?.i,page=root.mbBoardPages?.page;
 return held.filter(p=>p.i!==last&&p.i!==page&&!p.waiting);
}
let dialog=null,ui=null,lessons=null,busy=false,button=null,turn=0;const chosen=new Set();

function style(){
 document.head.append($('style',{textContent:`
#mb-archive{width:min(620px,96vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
#mb-archive::backdrop{background:#0006}#mb-archive [hidden]{display:none!important}
#mb-archive header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-archive h2{margin:0;font-size:18px}#mb-archive h3{margin:18px 0 6px;font-size:15px}#mb-archive p{margin:6px 0}
#mb-archive button{min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:none;font:600 14px system-ui,sans-serif;color:inherit;cursor:pointer}
#mb-archive button:disabled{opacity:.5;cursor:default}
#mb-archive header button{flex:none;width:44px;padding:0;border:0;font-size:24px;line-height:1}
#mb-archive .mba-main{width:100%;margin-top:10px;border-color:#1d4ed8;background:#1d4ed8;color:#fff}
#mb-archive .mba-bar{height:10px;margin-top:6px;border-radius:5px;background:color-mix(in srgb,var(--ink) 16%,transparent);overflow:hidden}
#mb-archive .mba-bar i{display:block;height:100%;background:#2f9e6b}#mb-archive .mba-bar[data-full] i{background:#dc6262}
#mb-archive .mba-bar+small{margin-top:6px}#mb-archive .mba-past{width:100%;margin-bottom:8px}
#mb-archive ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
#mb-archive li{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:6px 10px;border:1px solid var(--line);border-radius:10px}
#mb-archive label{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:40px;cursor:pointer}
#mb-archive input{flex:none;width:20px;height:20px;margin:0;accent-color:#1d4ed8}
#mb-archive .mba-name{flex:1 1 190px;min-width:0;overflow-wrap:anywhere;font-weight:600}
#mb-archive small{display:block;font-size:13px;font-weight:400;color:var(--muted)}
#mb-archive .mba-say:empty{display:none}#mb-archive .mba-say[data-bad]{color:#dc2626}
#mb-archive :focus-visible{outline:2px solid var(--accent);outline-offset:1px}`}));
}
function say(text='',bad=false){ui.say.textContent=text;ui.say.toggleAttribute('data-bad',bad)}
function name(title,note){return $('span',{className:'mba-name'},title,$('small',{textContent:note}))}
function paint(){
 if(!dialog?.open)return;
 const now=room().board();
 if(!now){say('Дошка ще завантажується.');return}
 const part=now.used/now.limit;ui.fill.textContent='Дошку заповнено '+(part<.01?'менш ніж на 1 %':'на '+percent(part));ui.bar.firstChild.style.width=Math.min(100,part*100)+'%';ui.bar.toggleAttribute('data-full',part>=.8);
 const left=space(now),past=pastOf(now),rest=past.filter(p=>!chosen.has(p.key));ui.left.textContent='Вільно '+mb(left.free)+(left.about?', '+left.about:'')+'.';
 ui.past.hidden=!rest.length;ui.past.disabled=busy;ui.past.textContent='Вибрати пройдені: '+past.length;
 const pages=now.pages.filter(p=>p.key);for(const key of chosen)if(!pages.some(p=>p.key===key))chosen.delete(key);
 ui.pages.replaceChildren(...pages.map(p=>{
  const box=$('input',{type:'checkbox',checked:chosen.has(p.key),disabled:busy,onchange:()=>{if(box.checked)chosen.add(p.key);else chosen.delete(p.key);ui.past.hidden=past.every(q=>chosen.has(q.key));paintMain()}});
  return $('li',{},$('label',{},box,name(p.title,'Займає '+percent(p.size/now.limit)+(p.closed?' · ще закритий для учня':past.some(q=>q.key===p.key)?' · пройдений':''))));
 }));
 ui.none.hidden=pages.length>0;paintMain();
 ui.kept.replaceChildren(...(lessons||[]).slice().reverse().map(l=>{
  const act=(text,fn,about)=>{const b=$('button',{type:'button',textContent:text,disabled:busy,onclick:()=>run(fn)});b.setAttribute('aria-label',about+': '+l.title);return b};
  return $('li',{},name(l.title,'Прибрано '+day(l.at)+(l.pupil?' · із записами учня':'')),
   act('Повернути',()=>back(l),'Повернути на дошку'),act('Файл',()=>file(l),'Зберегти у файл'),act('Видалити',()=>drop(l),'Видалити назавжди'));
 }));
 ui.empty.hidden=!lessons||lessons.length>0;
}
function choosePast(){for(const p of pastOf(room().board()))chosen.add(p.key);paint();ui.main.focus()}
function paintMain(){ui.main.disabled=busy||!chosen.size;ui.main.textContent=chosen.size>1?'Прибрати з дошки: '+chosen.size:'Прибрати з дошки'}
async function load(){const mine=++turn,list=await room().list();if(mine===turn){lessons=list;paint()}}
async function run(fn){
 if(busy)return;busy=true;say('');paint();
 try{await fn()}catch(e){say(e?.message||'Не вдалося. Спробуйте ще раз.',true)}
 finally{busy=false;try{await load()}catch{/* The list stays as it was. */}paint()}
}
async function putAway(keys){
 const pages=room().board()?.pages.filter(p=>keys.includes(p.key))||[];if(!pages.length)return false;
 const waiting=pages.filter(p=>p.waiting).map(p=>'«'+p.title+'»');
 const ask=(pages.length>1?'Прибрати уроки ('+pages.length+') з дошки?':'Прибрати з дошки «'+pages[0].title+'»?')+' Усі записи збережуться, урок можна повернути. Учень його не бачитиме, доки ви не повернете.'
  +(waiting.length?'\n\nУчень здав домашнє, яке ви ще не переглянули: '+waiting.join(', ')+'.':'');
 if(!await root.mbDialogs.confirm(ask,{no:'Скасувати',yes:'Прибрати'}))return false;
 await room().put(keys);return pages;
}
async function away(){
 const keys=[...chosen],done=await putAway(keys);if(!done)return;
 chosen.clear();say(done.length>1?'Уроки прибрано. Вони нижче, у списку прибраних.':'«'+done[0].title+'» тепер у списку прибраних, нижче.');
}
async function back(l){await room().restore(l.id);say('«'+l.title+'» знову на дошці.')}
async function file(l){
 const {raw}=await room().read(l.id),url=URL.createObjectURL(new Blob([raw],{type:'application/json'})),a=$('a',{href:url,download:(l.title.replace(/[\\/:*?"<>|]+/g,' ').trim()||'Урок')+'.json'});
 a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function drop(l){
 if(!await root.mbDialogs.confirm('Видалити назавжди «'+l.title+'»'+(l.pupil?' разом із записами учня':'')+'? Повернути його вже не можна буде.'))return;
 await room().remove(l.id);say('«'+l.title+'» видалено.');
}
function make(){
 style();
 ui={fill:$('span'),bar:$('div',{className:'mba-bar'},$('i')),say:$('p',{className:'mba-say'}),pages:$('ul'),none:$('p',{textContent:'На дошці немає заповнених сторінок.'}),main:$('button',{type:'button',className:'mba-main',onclick:()=>run(away)}),kept:$('ul'),left:$('small'),past:$('button',{type:'button',className:'mba-past',onclick:choosePast}),empty:$('p',{textContent:'Тут з’являться уроки, які ви приберете з дошки.'})};
 ui.say.setAttribute('role','status');
 dialog=$('dialog',{id:'mb-archive'},$('header',{},$('h2',{textContent:'Пройдені уроки'}),$('button',{type:'button',textContent:'×',ariaLabel:'Закрити',onclick:()=>dialog.close()})),
  $('div',{},ui.fill,ui.bar,ui.left),ui.say,$('h3',{textContent:'На дошці'}),ui.past,ui.pages,ui.none,ui.main,$('h3',{textContent:'Прибрані уроки'}),ui.kept,ui.empty);
 dialog.setAttribute('aria-label','Пройдені уроки');dialog.addEventListener('keydown',e=>e.stopPropagation());
 dialog.addEventListener('close',()=>{chosen.clear();turn++});
 document.body.append(dialog);
}
function open({past=false}={}){
 if(!room()?.available())return;
 if(!dialog)make();
 if(!dialog.open){say('');dialog.showModal()}
 const now=past&&room().board();
 if(now){const list=pastOf(now);for(const p of list)chosen.add(p.key);say(list.length?'Пройдені уроки вже позначено. Перевірте список і приберіть їх.':'Позначте уроки, які вже пройшли.')}
 paint();load().catch(e=>say(e?.message||'Не вдалося завантажити список.',true));
}
root.mbLessonArchive=Object.freeze({open,
 // For the board itself, while there is still some room (rooms.js).
 ending(){const left=space(room().board());return 'На дошці закінчується місце: вільно '+percent(left.part)+' ('+mb(left.free)+')'+(left.about?', '+left.about:'')+'. Приберіть пройдені уроки: записи збережуться, і кожен урок можна повернути.'},
 // Pages from a file did not fit.
 async refused(text){if(await root.mbDialogs.confirm(text+' Записи в них збережуться.',{no:'Скасувати',yes:'Прибрати уроки'}))open({past:true})},
 available:()=>!!room()?.available(),
 // The open page, from the menu of the page.
 async putOpen(){
  const page=root.mbBoardPages.page,key=room()?.board()?.pages[page]?.key;if(!key||busy)return;
  busy=true;try{const done=await putAway([key]);if(done)root.mbBoardPages.say('«'+done[0].title+'» прибрано з дошки. Повернути: «Урок» → «Пройдені уроки».')}
  catch(e){void root.mbDialogs.alert(e?.message||'Не вдалося. Спробуйте ще раз.')}finally{busy=false}
 }});
/* ---------- The button in «Урок» ---------- */
function paintButton(){
 const now=button&&room()?.available()?room().board():null;if(!now)return;
 let note=button.querySelector('small');if(!note){note=$('small');note.style.cssText='margin-left:auto;padding-left:10px;font-size:13px;opacity:.8';button.append(' ',note)};note.textContent='Вільно '+percent(space(now).part);
}
// The board is measured only when the menu is used.
document.addEventListener('click',e=>{if(e.target.closest?.('#mb18-lesson-btn'))paintButton()},true);
function install(){
 if(!room()?.available()){button?.remove();button=null;return}
 if(!button){button=$('button',{type:'button',id:'mb-archive-open',textContent:'Пройдені уроки',title:'Прибрати пройдений урок з дошки або повернути його',onclick:()=>{document.getElementById('mb18-lesson-btn')?.click();open()}});button.setAttribute('aria-haspopup','dialog')}
 const grid=document.querySelector('#mb18-lesson-pop .mb18-pop-grid');if(grid&&button.parentNode!==grid)grid.append(button);
}
root.addEventListener('mb-pages',()=>{install();if(dialog?.open&&!busy)paint()});
install();
})(window);
