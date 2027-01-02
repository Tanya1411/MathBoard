/* «Перевірка перед уроком»: one window says whether the teacher is signed in, the board is connected and saved, and the pupil can write.
   The facts come from the room (mbRoomReady in rooms.js); whatever is wrong has one button that puts it right. */
(function(root){
'use strict';
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(x=>x!=null&&x!==false));return el};
const ready=()=>root.mbRoomReady,HOUR=3600000,PAUSE=5000;
const time=at=>new Date(at).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});
const names=list=>list.slice(0,4).map(p=>p.name).join(', ')+(list.length>4?' та ще '+(list.length-4):'');
const WORDS={ok:'Гаразд',warn:'Зверніть увагу',bad:'Потрібно виправити',none:'Ще не перевірено'};
let dialog=null,ui=null,button=null,timer=0,turn=0,busy=false,shown='';

function style(){
 document.head.append($('style',{textContent:`
#mb-check{width:min(520px,96vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
#mb-check::backdrop{background:#0006}
#mb-check header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-check h2{margin:0;font-size:18px}#mb-check p{margin:6px 0 12px;font-weight:600}
#mb-check button{min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:none;font:600 14px system-ui,sans-serif;color:inherit;cursor:pointer}
#mb-check button:disabled{opacity:.5;cursor:default}
#mb-check header button{flex:none;width:44px;padding:0;border:0;font-size:24px;line-height:1}
#mb-check ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
#mb-check li{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px}
#mb-check li>span{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}
#mb-check strong{display:block}#mb-check small{display:block;font-size:14px;color:var(--muted)}
#mb-check i{flex:none;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:color-mix(in srgb,var(--ink) 16%,transparent);font:800 16px/1 system-ui,sans-serif}
#mb-check [data-state=ok] i{background:#1f7a50;color:#fff}#mb-check [data-state=warn] i{background:#efc336;color:#1b1b1b}#mb-check [data-state=bad] i{background:#c53030;color:#fff}
#mb-check li button{border-color:#1d4ed8;background:#1d4ed8;color:#fff}
#mb-check :focus-visible{outline:2px solid var(--accent);outline-offset:1px}`}));
}
// A row: its state, what is checked, what was found, and the one action that helps.
const row=(state,title,text,act,run)=>({state,title,text,act,run});
const away=fn=>()=>{dialog.close();fn()};
function signRow(f){
 if(!f.signedUntil)return row('bad','Вхід','Ви не ввійшли через Google.','Увійти',away(()=>root.mbTeacher.signIn()));
 if(f.signedUntil-Date.now()<HOUR)return row('warn','Вхід','Вхід закінчиться о '+time(f.signedUntil)+'. Щоб він не зник посеред уроку, вийдіть і ввійдіть знову.','Акаунт',away(()=>root.mbTeacher.signIn()));
 return row('ok','Вхід','Ви ввійшли через Google. Вхід діє до '+time(f.signedUntil)+'.');
}
const pupils=()=>away(()=>root.mbStudents?.open());
function boardRow(f){
 const title='Зв’язок';
 switch(f.board){
  case 'personal':return row('bad',title,'Це ваша особиста дошка, учень її не бачить. Відкрийте дошку учня через «Учні».','Відкрити «Учні»',pupils());
  case 'lost':
   if(!f.back)return row('bad',title,'Ця тимчасова дошка вже від’єднана, учень її не бачить. Відкрийте постійну дошку через «Учні».','Відкрити «Учні»',pupils());
   return f.signedUntil?row('bad',title,'Дошку від’єднано: те, що ви пишете, учень не бачить.','Повернутися на дошку',()=>ready().back()):
    row('bad',title,'Дошку від’єднано: те, що ви пишете, учень не бачить. Увійдіть, і вона підключиться сама.');
  case 'refused':return row('bad',title,'Сервер не відкриває цю дошку. Відкрийте її знову через «Учні».','Відкрити «Учні»',pupils());
  case 'offline':return row('bad',title,'Немає зв’язку із сервером. Перевірте інтернет.');
  case 'differs':return row('bad',title,'На цьому пристрої дошка відрізняється від спільної, тому нові записи не зберігаються.','Відкрити спільну дошку',()=>ready().update());
 }
 if(!f.lasting)return row('warn',title,'Підключено, але дошка тимчасова й зникне о '+time(f.until)+'.');
 return row('ok',title,(f.name?'Підключено постійну дошку: '+f.name:'Постійну дошку підключено')+'.');
}
function savedRow(f){
 const title='Збереження';
 if(f.board!=='on')return row('none',title,'Перевіримо, коли дошка підключиться.');
 const tidy=root.mbLessonArchive?.available()?['Пройдені уроки',away(()=>root.mbLessonArchive.open())]:[];
 if(f.full)return row('bad',title,'Дошка заповнена, нові записи не зберігаються.',...tidy);
 if(!f.saved)return row('bad',title,'Останні зміни ще не дійшли до сервера. Зачекайте трохи, перевірка повториться сама.');
 const now=root.mbRoomArchive?.available()?root.mbRoomArchive.board():null,part=now?now.used/now.limit:0;
 if(part>.9)return row('warn',title,'Усе збережено, але дошку заповнено на '+Math.round(part*100)+' %. На уроці може забракнути місця.',...tidy);
 return row('ok',title,'Усе збережено на сервері.'+(f.drive?'':' Копія на Google Диск зараз не зберігається.'));
}
function writeRow(f){
 const title='Учень може писати',access=away(()=>ready().access());
 if(f.board!=='on')return row('none',title,'Перевіримо, коли дошка підключиться.');
 const waiting=f.pupils.filter(p=>p.waiting),known=f.pupils.filter(p=>!p.waiting),readers=known.filter(p=>!p.write),here=known.filter(p=>p.online);
 if(waiting.length)return row('warn',title,'Чекає на ваш дозвіл увійти: '+names(waiting)+'.','Хто на дошці',access);
 if(f.demo&&(!known.length||readers.length))return row('warn',title,'Зараз пишете лише ви'+(known.length>readers.length?'. Лише дивляться: '+names(readers):', учень тільки дивиться')+'.','Дозволити писати',()=>ready().write());
 if(!known.length)return row('warn',title,'Писати дозволено, але за посиланням ще ніхто не заходив. Надішліть його учневі.','Посилання для учня',access);
 if(readers.length)return readers.some(p=>p.online)?row('warn',title,'Лише дивляться: '+names(readers)+'.','Дозволити писати',()=>ready().write()):
  row('warn',title,'Лише дивляться: '+names(readers)+'. Дозволити писати можна, коли учень зайде на дошку.');
 const page=root.mbBoardPages?.list()[root.mbBoardPages.page];
 if(page?.closed)return row('warn',title,'Дозволено, але сторінка «'+page.title+'» ще закрита: учень бачить лише її назву.','Відкрити сторінку',()=>{
  // The lesson cannot be changed under an open window, so this one steps aside for the moment.
  dialog.close();let done;try{done=root.mbBoardPages.mark([[root.mbBoardPages.page,{closed:false}]])}finally{dialog.showModal()}
  if(!done)throw Error('Завершіть редагування й спробуйте ще раз.');
  root.mbRoomTouch?.();
 });
 const stages=(page?.blocks||[]).filter(b=>b.stage),open=stages.filter(b=>!b.closed).length;
 return row('ok',title,'Дозволено: '+names(known)+'. '+(here.length?'Зараз на дошці: '+names(here)+'.':'Зараз на дошці ще нікого немає.')+(stages.length?' Відкрито етапів: '+open+' з '+stages.length+'.':''));
}
function paint(rows){
 const key=JSON.stringify([rows,busy]);if(key===shown)return;shown=key;
 const wrong=rows.filter(r=>r.state==='bad'||r.state==='warn').length,focused=ui.list.contains(document.activeElement);
 ui.sum.textContent=wrong?'Перед уроком зверніть увагу: '+wrong:'Усе готово до уроку.';
 ui.list.replaceChildren(...rows.map(r=>{
  const mark=$('i',{textContent:{ok:'✓',warn:'!',bad:'×',none:'–'}[r.state]}),li=$('li',{},mark,$('span',{},$('strong',{textContent:r.title}),$('small',{textContent:r.text})),
   r.act&&$('button',{type:'button',textContent:r.act,disabled:busy,onclick:()=>fix(r.run)}));
  mark.setAttribute('role','img');mark.setAttribute('aria-label',WORDS[r.state]);li.dataset.state=r.state;return li;
 }));
 if(focused)(ui.list.querySelector('button:not(:disabled)')||ui.close).focus();
}
let last=[];
async function check(){
 clearTimeout(timer);const mine=++turn;
 try{const f=await ready().facts();if(mine!==turn||!dialog.open)return;last=[signRow(f),boardRow(f),savedRow(f),writeRow(f)];paint(last)}
 catch(e){if(mine===turn)ui.sum.textContent=e?.message||'Не вдалося перевірити.'}
 if(mine===turn&&dialog.open)timer=setTimeout(check,PAUSE);
}
async function fix(run){
 if(busy)return;busy=true;turn++;clearTimeout(timer);paint(last);let problem='';
 try{await run()}catch(e){problem=e?.message||'Не вдалося. Спробуйте ще раз.'}
 busy=false;if(!dialog.open)return;
 await check();if(problem)ui.sum.textContent=problem;
}
function make(){
 style();
 ui={sum:$('p'),list:$('ul'),close:$('button',{type:'button',textContent:'×',ariaLabel:'Закрити',onclick:()=>dialog.close()})};
 ui.sum.setAttribute('role','status');
 dialog=$('dialog',{id:'mb-check'},$('header',{},$('h2',{textContent:'Перевірка перед уроком'}),ui.close),ui.sum,ui.list);
 dialog.setAttribute('aria-label','Перевірка перед уроком');dialog.addEventListener('keydown',e=>e.stopPropagation());
 dialog.addEventListener('close',()=>{if(!dialog.open){turn++;clearTimeout(timer)}});
 document.body.append(dialog);
}
function open(){
 if(!ready()?.available())return;
 if(!dialog)make();
 if(dialog.open)return;
 shown='';last=[];ui.list.replaceChildren();ui.sum.textContent='Перевіряємо…';dialog.showModal();void check();
}
root.mbBoardCheck=Object.freeze({open});
/* ---------- The first button in «Урок» ---------- */
function install(){
 if(!ready()?.available()){button?.remove();button=null;return}
 if(!button){button=$('button',{type:'button',id:'mb-check-open',textContent:'Перевірка перед уроком',title:'Чи ви ввійшли, чи дошка підключена й збережена, чи може учень писати',onclick:()=>{document.getElementById('mb18-lesson-btn')?.click();open()}});button.setAttribute('aria-haspopup','dialog')}
 const grid=document.querySelector('#mb18-lesson-pop .mb18-pop-grid');if(grid&&button.parentNode!==grid)grid.prepend(button);
}
for(const name of ['mb-pages','mb-cut-off'])root.addEventListener(name,install);
install();
})(window);
