// The task panel and the answer bar under every task on the board.
(()=>{'use strict';
const lib=window.mbTopicTasks,checker=window.mbTaskCheck,fractions=window.mbFractions;if(!lib||!checker||!fractions)return;
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children);return el};
const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
const icons={
 star:'M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z',
 home:'M4 11.5L12 4l8 7.5M6.5 9.5V20h11V9.5',
 key:'M11 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M11 12h10v4M17 12v3',
 bulb:'M9 18h6M10 21h4M8.500 14.500a6 6 0 1 1 7 0c-.7.600-1 1.200-1 2h-5c0-.8-.3-1.400-1-2z',
 again:'M20 11a8 8 0 1 0-2.300 6.300M20 5v6h-6',
 space:'M4 4h16M4 20h16M12 8v8M9 13.500l3 3 3-3'
};
const memory='mb-topic-tasks-v1',ownMemory='mb-own-tasks-v1';
const load=(key,empty)=>{try{return JSON.parse(localStorage.getItem(key))||empty}catch{return empty}};
const store=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}};
const saved=load(memory,{});
const classes=[...new Set(lib.topics.map(t=>t.grade))],grades=[...classes,'topic','НМТ','own'];
const tabs=[['class','Класи','Задачі за класами'],['topic','Теми','Задачі за темами'],['НМТ','НМТ','Підготовка до НМТ'],['own','','Мої та обране']];
let grade=grades.includes(saved.grade)?saved.grade:5,chosen=saved.topics&&typeof saved.topics==='object'?saved.topics:{},level=[1,2,3].includes(saved.level)?saved.level:0;
let own=load(ownMemory,[]);own=Array.isArray(own)?own.filter(t=>typeof t?.text==='string'&&t.text):[];
let lastClass=classes.includes(grade)?grade:classes.includes(saved.lastClass)?saved.lastClass:5;
let tasks=[],panel=null,button=null,basket=[];
// Choices of the topic list: `name` is shown, `id` is remembered, `group` is the subject heading.
const choices=()=>{
 if(grade==='topic')return lib.sections.flatMap(s=>[{id:s.title,name:s.title+': усі класи',group:s.title,topic:s},
  ...s.topics.map(t=>({id:s.title+'|'+t.key,name:t.title+', '+t.grade+' клас',group:s.title,topic:t}))]);
 return (grade==='НМТ'?lib.sets:lib.topics.filter(t=>t.grade===grade)).map(t=>({id:t.title,name:t.title,topic:t}));
};
const keep=()=>store(memory,{grade,lastClass,topics:chosen,level});
const classOf=task=>Number(String(task.ref||'').split('|')[0])||0;
const clean=text=>text.replace(/√\[4\]/g,'∜');

// Only the teacher adds tasks and sees answers: not a pupil in a shared room or in pupil mode.
const inRoom=()=>new URLSearchParams(location.search).has('mbOnlineRoom');
function pupil(){
 if(document.body.classList.contains('mb128-student-mode'))return true;
 if(!inRoom())return false;
 try{return JSON.parse(sessionStorage.getItem('mb310-room-session'))?.role!=='owner'}catch{return true}
}
const mayWrite=()=>!inRoom()||window.mbRoomAccess?.().canEdit===true;
const canvas=()=>document.getElementById('c').getBoundingClientRect();
function freeArea(){
 const c=canvas(),area={x0:0,y0:0,x1:c.width,y1:c.height};
 if(!panel||panel.hidden)return area;
 const p=panel.getBoundingClientRect();
 if(p.width>c.width*.7)area.y1=Math.max(120,p.top-c.top);
 else area.x1=Math.max(200,p.left-c.left);
 return area;
}
function put(task,state){
 const number=window.mbTaskBoard?.insert(task,freeArea());
 if(!number)return;
 state.closest('.mbtt-card').classList.add('done');state.textContent='✓ На дошці, № '+number;
}
// Several tasks at once, such as a warm-up: the first of them stays in view.
function putAll(list,text){
 const board=window.mbTaskBoard,numbers=list.map(t=>board?.insert(t,freeArea())).filter(Boolean);if(!numbers.length)return 0;
 const first=board.view().tasks.find(t=>t.number===numbers[0]);if(first)board.focus(first.id,freeArea());
 if(panel)status(text);tick(true);return numbers.length;
}
let warming=false;
function warmButton(){
 const b=$('button',{type:'button',className:'mbtt-warm',textContent:'Розминка зі слабких тем',title:'Поставити на дошку 3–5 задач із тем, де в домашніх і вправах найбільше помилок'});
 b.onclick=async()=>{if(warming)return;warming=true;b.disabled=true;status('');try{await window.mbHomework.warmup()}finally{warming=false;b.disabled=false}};
 return b;
}
const sameTask=(a,b)=>a.text===b.text;
function toggleOwn(task){
 const i=own.findIndex(t=>sameTask(t,task));
 if(i<0)own.unshift({text:task.text,answer:task.answer||'',hint:task.hint||'',...(task.topic?{topic:task.topic}:{}),...(task.ref?{ref:task.ref}:{}),...(task.fig?{fig:task.fig}:{})});else own.splice(i,1);
 if(!store(ownMemory,own))status('Не вдалося зберегти: у браузері немає місця.');
}
function status(text){panel.querySelector('.mbtt-status').textContent=text}
function mark(name,label,on,action){
 const b=$('button',{type:'button',className:'mbtt-mark',title:label,innerHTML:icon(icons[name])});
 b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(on));
 b.onclick=()=>{action();b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'))};
 return b;
}
function card(task,where=false){
 const text=$('span',{},...fractions.draw(clean(task.text))),from=where&&classOf(task)?[$('i',{textContent:classOf(task)+' клас · '+task.topic})]:[],answer=$('em',{},'Відповідь: ',...fractions.draw(task.answer||'не вказано')),state=$('small');
 const main=$('button',{type:'button',className:'mbtt-put',title:'Поставити на дошку'},...from,text,answer,state);
 main.onclick=()=>put(task,state);
 const marks=$('div',{className:'mbtt-marks'},mark('star','В обране',own.some(t=>sameTask(t,task)),()=>toggleOwn(task)));
 if(window.mbHomework)marks.append(mark('home','Додому',basket.some(t=>sameTask(t,task)),()=>{
  const i=basket.findIndex(t=>sameTask(t,task));if(i<0)basket.push(task);else basket.splice(i,1);paintBasket();
 }));
 return $('div',{className:'mbtt-card'},main,marks);
}
function paintBasket(){
 const bar=panel.querySelector('.mbtt-basket');bar.hidden=!basket.length;
 bar.querySelector('button').textContent='Задати додому: '+basket.length;
 panel.querySelector('[data-homework]').hidden=!window.mbHomework;
}
function ownForm(){
 const text=$('textarea',{rows:2,maxLength:600,placeholder:'Умова своєї задачі'}),answer=fractions.field({label:'Відповідь до своєї задачі',maxLength:120}),look=$('p',{className:'mbtt-look',hidden:true});
 text.setAttribute('aria-label','Умова своєї задачі');
 // The condition is typed in a line; a fraction in it is shown at once as it will stand on the board.
 text.oninput=()=>{const seen=fractions.draw(text.value);look.hidden=typeof seen[0]==='string';look.replaceChildren(...look.hidden?[]:seen)};
 const topic=window.mbHomework?.topicSelect?.()||'';
 const form=$('form',{className:'mbtt-own'},text,look,$('div',{className:'mbtt-reply'},answer.root,fractions.button(()=>answer)),topic,$('button',{type:'submit',textContent:'Додати свою задачу'}));
 form.onsubmit=e=>{e.preventDefault();if(answer.unfinished){status('Допишіть дріб у відповіді.');return answer.focus()}const task={text:text.value.trim(),answer:answer.value.trim(),...(topic.value?{topic:topic.value}:{})};if(!task.text)return text.focus();
  if(!own.some(t=>sameTask(t,task)))toggleOwn(task);show()};
 return form;
}
function show(fresh=true){
 const words=panel.querySelector('[type=search]').value.trim(),mine=grade==='own',list=mine?[]:choices(),choice=list.find(c=>c.id===chosen[grade])||list[0],topic=choice?.topic,tab=classes.includes(grade)?'class':grade;
 status('');
 if(words)tasks=[...own.filter(t=>t.text.toLowerCase().includes(words.toLowerCase())),...lib.search(words)];
 else if(mine)tasks=own.slice();
 else if(fresh||!tasks.length){tasks=lib.generate(topic,null,level);if(topic.topics)tasks.sort((a,b)=>classOf(a)-classOf(b))}
 for(const b of panel.querySelectorAll('[data-grade]'))b.setAttribute('aria-pressed',String(!words&&b.dataset.grade===String(grade)));
 for(const b of panel.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(!words&&b.dataset.tab===tab));
 panel.querySelector('.mbtt-classes').hidden=!!words||tab!=='class';
 panel.querySelector('.mbtt-pick').hidden=!!words||mine;
 panel.querySelector('[data-more]').hidden=mine&&!words;
 if(!mine){
  const groups=new Map(),items=[];
  for(const c of list){
   const option=new Option(c.name,c.id,false,c===choice);
   if(!c.group){items.push(option);continue}
   let group=groups.get(c.group);if(!group){group=$('optgroup',{label:c.group});groups.set(c.group,group);items.push(group)}
   group.append(option);
  }
  panel.querySelector('[data-topic]').replaceChildren(...items);
 }
 panel.querySelector('[data-level]').value=String(level);
 const cards=tasks.map(t=>card(t,!!words||!!topic?.topics));
 if(!words&&mine)cards.push(ownForm());
 if(!words&&grade==='НМТ'&&window.mbHomework?.exam)cards.unshift($('button',{type:'button',className:'mbtt-exam',textContent:'Пробний НМТ: 22 завдання, 60 хвилин',onclick:()=>window.mbHomework.exam()}));
 if(!words&&!mine&&grade!=='НМТ'&&window.mbHomework?.warmup)cards.unshift(warmButton(),$('button',{type:'button',className:'mbtt-test',textContent:'Контрольна за варіантами',title:'Ті самі типи задач, інші числа й ключ до кожного варіанта',onclick:()=>window.mbHomework.test([],topic?.topics?'':topic?.key)}));
 if(!tasks.length)cards.unshift($('p',{textContent:words?'Нічого не знайдено. Спробуйте одне слово, наприклад «конус».':mine?'Тут будуть ваші задачі та ті, які ви позначите зірочкою.':'У цій темі немає задач такого рівня. Оберіть інший рівень.'}));
 panel.querySelector('.mbtt-list').replaceChildren(...cards);
 paintBasket();
}
function build(){
 panel=$('section',{id:'mb-topic-tasks',hidden:true});panel.setAttribute('aria-label','Задачі');
 panel.innerHTML='<header><input type="search" placeholder="Знайти задачу" aria-label="Знайти задачу"><button type="button" data-close aria-label="Закрити задачі">×</button></header>'
  +'<div class="mbtt-grades mbtt-tabs" role="group" aria-label="Які задачі показати">'+tabs.map(([id,name,label])=>'<button type="button" data-tab="'+id+'" aria-label="'+label+'" title="'+label+'">'+(name||icon(icons.star))+'</button>').join('')+'</div>'
  +'<div class="mbtt-grades mbtt-classes" role="group" aria-label="Клас">'+classes.map(g=>'<button type="button" data-grade="'+g+'" aria-label="'+g+' клас">'+g+'</button>').join('')+'</div>'
  +'<div class="mbtt-pick"><select data-topic aria-label="Тема"></select><select data-level aria-label="Складність"><option value="0">Усі рівні</option><option value="1">Легкі</option><option value="2">Середні</option><option value="3">Важкі</option></select></div>'
  +'<div class="mbtt-list"></div><p class="mbtt-status" role="status"></p><div class="mbtt-basket" hidden><button type="button"></button><button type="button" data-test>Контрольна за варіантами</button></div>'
  +'<footer><button type="button" data-more>Інші задачі</button><button type="button" data-homework>Домашні</button><label><input type="checkbox"> Відповіді</label></footer>';
 panel.querySelector('[data-close]').onclick=()=>toggle(false);
 const find=panel.querySelector('[type=search]');let timer;
 find.oninput=()=>{clearTimeout(timer);timer=setTimeout(show,180)};
 const turn=to=>{find.value='';grade=to;if(classes.includes(to))lastClass=to;keep();show()};
 for(const b of panel.querySelectorAll('[data-grade]'))b.onclick=()=>turn(Number(b.dataset.grade));
 for(const b of panel.querySelectorAll('[data-tab]'))b.onclick=()=>turn(b.dataset.tab==='class'?lastClass:b.dataset.tab);
 panel.querySelector('[data-topic]').onchange=e=>{chosen={...chosen,[grade]:e.target.value};keep();show()};
 panel.querySelector('[data-level]').onchange=e=>{level=Number(e.target.value);keep();show()};
 panel.querySelector('[data-more]').onclick=()=>show();
 panel.querySelector('[data-homework]').onclick=()=>window.mbHomework?.open();
 panel.querySelector('footer input').onchange=e=>panel.classList.toggle('answers',e.target.checked);
 panel.querySelector('.mbtt-basket button').onclick=()=>window.mbHomework?.create(basket.slice(),()=>{basket=[];show(false)});
 panel.querySelector('[data-test]').onclick=()=>window.mbHomework?.test(basket.slice());
 panel.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')toggle(false)});
 for(const type of ['pointerdown','wheel','paste'])panel.addEventListener(type,e=>e.stopPropagation(),{passive:true});
 document.body.append(panel);
 // Properties or the model list may dock on the right: stay beside them, over the canvas.
 new ResizeObserver(place).observe(document.getElementById('c'));
}
function place(){
 const box=canvas();
 panel.style.setProperty('--mbtt-top',Math.max(8,box.top+8)+'px');
 panel.style.setProperty('--mbtt-right',Math.max(12,innerWidth-box.right+4)+'px');
}
function toggle(open=!panel||panel.hidden){
 if(open&&!panel)build();
 if(!panel)return;
 if(open){
  place();
  show(false);
  // On a phone the drawer with this button would cover the canvas.
  document.querySelector('body.mb1708-mobile #mb1708-toolbar [data-menu][aria-expanded=true]')?.click();
 }
 panel.hidden=!open;button.setAttribute('aria-expanded',String(open));
 if(!open)button.focus({preventScroll:true});
}

/* ---------- Answer bar under each task ---------- */
let layer=null,dots=null,seen='',opened=new Map(),lastPage=-1;
const bars=new Map();
function tool(name,label,action){const b=$('button',{type:'button',title:label,innerHTML:icon(icons[name])});b.setAttribute('aria-label',label);b.onclick=action;return b}
function bar(id){
 const input=fractions.field(),verdict=$('b'),note=$('p');note.setAttribute('role','status');
 const say=text=>{note.dataset.text='';note.textContent=text};
 const send=()=>{const b=bars.get(id),t=b?.task;if(!t||input.value.trim()===t.reply)return;
  if(input.unfinished){b.draft=true;tick(true);return}
  b.draft=false;if(window.mbTaskBoard.reply(id,input.value))tick(true);else{input.value=t.reply;say('Зараз змінити відповідь не можна.')}};
 input.root.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();input.blur()}if(e.key==='Escape'){const b=bars.get(id);b.draft=false;input.value=b.task.reply;input.blur()}});
 // Repainting moves the focus from one part of the answer to another: only leaving the whole field sends it.
 input.root.addEventListener('focusout',()=>setTimeout(()=>{if(!input.focused)send()}));
 const fraction=fractions.button(()=>input);
 input.root.addEventListener('input',()=>{if(bars.get(id)?.draft)tick(true)});
 const open=what=>()=>{opened.set(id,opened.get(id)===what?'':what);tick(true)};
 const key=tool('key','Показати відповідь',open('key')),bulb=tool('bulb','Підказка',open('hint'));
 const again=tool('again','Схожа задача',()=>{const t=bars.get(id).task,task=lib.similar(t.ref,t.text);if(task)window.mbTaskBoard.insert(task,freeArea(),id);tick(true)});
 const space=tool('space','Більше місця для розв’язання',()=>{window.mbTaskBoard.space(id);tick(true)});
 const row=$('div',{className:'mbta-row'},input.root,fraction,verdict,bulb,key,again,space),root=$('div',{className:'mbta'},row,note);
 for(const type of ['pointerdown','mousedown','touchstart','dblclick','paste'])root.addEventListener(type,e=>e.stopPropagation(),{passive:true});
 root.addEventListener('keydown',e=>e.stopPropagation());
 layer.append(root);
 return {root,input,fraction,draft:false,verdict,note,key,bulb,again,space,task:null};
}
function verdictOf(t){
 if(!t.reply)return '';
 if(!t.answer)return 'given';
 const r=checker.check(t.reply,t.answer,t.text);return r===true?'ok':r===false?'bad':'given';
}
const quiet=()=>document.body.matches('.lesson-presenting')||!!document.querySelector('dialog[open]');
function tick(force=false){
 const board=window.mbTaskBoard;if(!board||!layer)return;
 const teacher=!pupil(),write=mayWrite(),c=canvas(),stamp=[board.stamp(),teacher,write,quiet(),c.left,c.top,c.width,panel&&!panel.hidden].join('|');
 if(stamp===seen&&!force)return false;
 seen=stamp;
 const view=quiet()?{tasks:[],zoom:1,page:lastPage}:board.view();
 if(view.page!==lastPage){opened.clear();lastPage=view.page}
 const o=layer.offsetParent?.getBoundingClientRect()||{left:0,top:0},host=layer.offsetParent;
 layer.style.cssText='left:'+(c.left-o.left-(host?.clientLeft||0))+'px;top:'+(c.top-o.top-(host?.clientTop||0))+'px;width:'+c.width+'px;height:'+c.height+'px';
 const live=new Set();
 for(const t of view.tasks){
  const visible=view.zoom>=.45&&t.bottom>-40&&t.bottom<c.height&&t.x<c.width&&t.right>0;
  if(!visible)continue;
  live.add(t.id);
  let b=bars.get(t.id);if(!b){b=bar(t.id);bars.set(t.id,b)}
  b.task=t;
  const v=verdictOf(t),what=opened.get(t.id)||'',edit=write&&!t.locked,answer=write&&!t.answerLocked;
  b.root.style.transform='translate('+Math.round(Math.max(4,Math.min(t.x,c.width-(teacher?300:210))))+'px,'+Math.round(t.bottom+4)+'px)';
  b.root.dataset.verdict=v;
  if(!b.input.focused&&!b.draft)b.input.value=t.reply;
  b.input.readOnly=!answer;b.input.root.hidden=!answer&&!t.reply;b.fraction.hidden=!answer;b.input.label='Відповідь до задачі '+t.number;
  b.verdict.textContent=v==='ok'?'✓':v==='bad'?'✗':'';b.verdict.title=v==='ok'?'Правильно':v==='bad'?'Неправильно':'';
  b.key.hidden=!teacher||!t.answer;b.bulb.hidden=!t.hint;b.again.hidden=!teacher||!edit||!t.ref;b.space.hidden=!teacher||!edit||t.last;
  b.key.setAttribute('aria-expanded',String(what==='key'));b.bulb.setAttribute('aria-expanded',String(what==='hint'));
  const text=what==='key'&&teacher?'Відповідь: '+t.answer:what==='hint'?t.hint:b.draft&&b.input.unfinished?'Допишіть дріб.':v==='bad'?'Поки що неправильно. Спробуйте ще раз.':'';
  if(b.note.dataset.text!==text){b.note.dataset.text=text;b.note.replaceChildren(...fractions.draw(text))}
 }
 for(const [id,b] of bars)if(!live.has(id)){b.input.blur();b.root.remove();bars.delete(id)}
 paintDots(view,c);
 return true;
}
// Numbers of the tasks on this page: one tap brings a task into view. Away from the tasks, such as at another stage
// of the lesson, the numbers would seem to belong to what is shown there. Half a screen below a task is room to solve it.
const near=(t,c)=>t.y<c.height&&t.bottom+c.height/2>0&&t.x<c.width&&t.right>0;
function paintDots(view,c){
 dots.hidden=view.tasks.length<2||!view.tasks.some(t=>near(t,c));if(dots.hidden)return;
 let now=view.tasks.findLast(t=>t.y<c.height*.45)||view.tasks[0];
 const mark=JSON.stringify(view.tasks.map(t=>[t.id,t.number,verdictOf(t),t===now]));
 if(dots.dataset.mark===mark)return;dots.dataset.mark=mark;
 dots.replaceChildren(...view.tasks.map(t=>{
  const b=$('button',{type:'button',textContent:t.number});b.setAttribute('aria-label','Перейти до задачі '+t.number);
  if(t===now)b.setAttribute('aria-current','true');b.dataset.verdict=verdictOf(t);
  b.onclick=()=>{window.mbTaskBoard.focus(t.id,freeArea());tick(true)};return b;
 }));
 dots.querySelector('[aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function startBars(){
 layer=$('div',{id:'mb-task-bars'});dots=$('nav',{id:'mb-task-dots',hidden:true});dots.setAttribute('aria-label','Задачі на дошці');
 dots.addEventListener('pointerdown',e=>e.stopPropagation());
 layer.append(dots);document.getElementById('c').parentElement.append(layer); // Next to the canvas, so that its controls stay on top.
 // Smooth while the board moves, rare checks while it rests.
 let calm=0;
 const loop=()=>{if(!document.hidden)calm=tick()?0:calm+1;if(calm<20)requestAnimationFrame(loop);else setTimeout(loop,120)};
 loop();
 // While drawing, the bars must not catch the pen.
 addEventListener('pointerdown',e=>{if(e.target?.id==='c')layer.classList.add('drawing')},true);
 for(const type of ['pointerup','pointercancel'])addEventListener(type,()=>layer.classList.remove('drawing'),true);
}

const css=`
#mb-topic-tasks{position:fixed;z-index:6500;right:var(--mbtt-right,12px);top:var(--mbtt-top,60px);bottom:76px;width:340px;max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;flex-direction:column;gap:9px;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);box-shadow:0 10px 34px #0003;font:14px/1.4 system-ui,sans-serif}
#mb-topic-tasks [hidden],#mb-topic-tasks[hidden],#mb-topic-tasks-btn[hidden],#mb-task-bars [hidden]{display:none!important}
#mb-topic-tasks header,#mb-topic-tasks footer{display:flex;align-items:center;justify-content:space-between;gap:8px}
#mb-topic-tasks :where(button,select,textarea,input:not([type=checkbox])){font:inherit;color:inherit;border:1px solid var(--line);border-radius:9px;background:var(--bg);min-height:36px;padding:4px 10px;box-sizing:border-box}
#mb-topic-tasks :is(button,select){cursor:pointer}
#mb-topic-tasks header input{flex:1;min-width:0}
#mb-topic-tasks [data-close]{border:0;background:none;font-size:22px;line-height:1;width:36px;padding:0}
#mb-topic-tasks .mbtt-grades{display:flex;gap:3px}
#mb-topic-tasks .mbtt-grades button{flex:1 1 0;min-width:0;padding:0;font-size:13px;display:grid;place-items:center}
#mb-topic-tasks .mbtt-tabs button{flex-grow:2}
#mb-topic-tasks .mbtt-tabs [data-tab=own]{flex-grow:1}
#mb-topic-tasks .mbtt-grades [aria-pressed=true]{background:var(--mm-fill,var(--accent));border-color:var(--mm-fill,var(--accent));color:#fff;font-weight:700}
#mb-topic-tasks .mbtt-pick{display:flex;gap:6px}
#mb-topic-tasks [data-topic]{flex:1;min-width:0}
#mb-topic-tasks [data-level]{flex:0 0 108px;padding:4px 6px}
#mb-topic-tasks .mbtt-list{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;overscroll-behavior:contain}
#mb-topic-tasks .mbtt-list p,#mb-topic-tasks .mbtt-status{margin:0}
#mb-topic-tasks .mbtt-status:empty{display:none}
#mb-topic-tasks .mbtt-card{flex:none;display:flex;border:1px solid var(--line);border-radius:10px;background:var(--bg)}
#mb-topic-tasks .mbtt-card:is(:hover,.done){border-color:var(--accent)}
#mb-topic-tasks .mbtt-put{flex:1;min-width:0;display:grid;align-content:center;gap:4px;height:auto;padding:10px 4px 10px 12px;border:0;background:none;text-align:left;white-space:pre-line;overflow-wrap:anywhere;font-weight:400}
#mb-topic-tasks .mbtt-put em{display:none;font-style:normal;font-weight:600}
#mb-topic-tasks .mbtt-put i{font-style:normal;font-size:12px;opacity:.75}
#mb-topic-tasks.answers .mbtt-put em{display:block}
#mb-topic-tasks .mbtt-put small{color:var(--accent);font-size:12px}
#mb-topic-tasks .mbtt-put small:empty{display:none}
#mb-topic-tasks .mbtt-marks{display:flex;flex-direction:column;padding:4px 4px 4px 0}
#mb-topic-tasks .mbtt-mark{width:34px;min-height:32px;padding:0;border:0;background:none;display:grid;place-items:center;opacity:.65}
#mb-topic-tasks .mbtt-mark:hover{opacity:1}
#mb-topic-tasks .mbtt-mark[aria-pressed=true]{opacity:1;color:var(--accent)}
#mb-topic-tasks .mbtt-mark[aria-pressed=true] path{fill:currentColor;fill-opacity:.35}
#mb-topic-tasks .mbtt-own{display:grid;gap:6px;flex:none}
#mb-topic-tasks .mbtt-look{white-space:pre-wrap;padding:0 4px}
#mb-topic-tasks .mbtt-reply{display:flex;gap:6px;align-items:center}
#mb-topic-tasks .mbtt-reply .mbf-field{flex:1;min-width:0;min-height:36px;padding:0 10px;border:1px solid var(--line);border-radius:9px;background:var(--bg)}
#mb-topic-tasks .mbtt-reply .mbf-plain{height:36px}#mb-topic-tasks .mbtt-reply .mbf-plain input{padding:0}
#mb-topic-tasks .mbtt-reply .mbf-button{flex:none;width:36px;padding:0;display:grid;place-items:center}
#mb-topic-tasks .mbtt-own textarea{resize:vertical;padding:8px 10px}
#mb-topic-tasks :is(.mbtt-basket button,.mbtt-exam){flex:none;width:100%;background:var(--mm-fill,var(--accent));border-color:var(--mm-fill,var(--accent));color:#fff;font-weight:700}
#mb-topic-tasks :is(.mbtt-warm,.mbtt-test){flex:none;width:100%;border-color:var(--accent);font-weight:600}
#mb-topic-tasks .mbtt-basket [data-test]{margin-top:6px;background:var(--bg);color:inherit}
#mb-topic-tasks label{display:flex;align-items:center;gap:6px;min-height:36px;cursor:pointer}
#mb-topic-tasks :focus-visible,#mb-task-bars :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
#mb-task-bars{position:absolute;z-index:17;overflow:hidden;pointer-events:none;font:14px/1.35 system-ui,sans-serif}
#mb-task-bars .mbta{position:absolute;left:0;top:0;max-width:min(520px,100%)}
#mb-task-bars .mbta-row{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid #b9c3d6;border-radius:9px;background:#fffffff0;color:#172033;pointer-events:auto}
#mb-task-bars.drawing :is(.mbta-row,#mb-task-dots){pointer-events:none}
#mb-task-bars .mbf-field{min-width:112px;max-width:260px;min-height:30px;border-radius:7px;background:#eef2f9;color:#172033;padding:0 5px}
#mb-task-bars .mbf-field.mbf-plain{width:112px;height:30px;padding:0}
#mb-task-bars .mbf-field input:focus-visible{outline:none}#mb-task-bars .mbf-field:focus-within{outline:2px solid var(--accent);outline-offset:-1px}
#mb-task-bars input{font:inherit;color:#172033}#mb-task-bars .mbf-plain input{padding:2px 8px!important}
#mb-task-bars input::placeholder{color:#5b667c}
#mb-task-bars .mbta b{min-width:0;font-size:17px;line-height:1}
#mb-task-bars .mbta b:not(:empty){padding:0 5px}
#mb-task-bars .mbta button{width:30px;height:30px;display:grid;place-items:center;padding:0;border:0;border-radius:7px;background:none;color:#44506a;cursor:pointer}
#mb-task-bars .mbta button:is(:hover,[aria-expanded=true]){background:#dfe7f5;color:#172033}
#mb-task-bars [data-verdict=ok] .mbf-field{background:#d9f3e0}#mb-task-bars [data-verdict=ok] b{color:#137a3c}
#mb-task-bars [data-verdict=bad] .mbf-field{background:#fde3e1}#mb-task-bars [data-verdict=bad] b{color:#b3261e}
#mb-task-bars .mbta p{margin:3px 0 0;padding:5px 9px;width:fit-content;max-width:100%;box-sizing:border-box;border:1px solid #b9c3d6;border-radius:8px;background:#fffffff5;color:#172033}
#mb-task-bars .mbta p:empty{display:none}
#mb-task-dots{position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;gap:3px;max-width:calc(100% - 24px);overflow-x:auto;padding:3px;border:1px solid #b9c3d6;border-radius:10px;background:#fffffff0;pointer-events:auto;scrollbar-width:none}
#mb-task-dots button{flex:none;min-width:28px;height:28px;padding:0 6px;border:0;border-radius:7px;background:none;color:#172033;font:600 13px system-ui,sans-serif;cursor:pointer}
#mb-task-dots button:hover{background:#dfe7f5}
#mb-task-dots [data-verdict=ok]{color:#137a3c}#mb-task-dots [data-verdict=bad]{color:#b3261e}
#mb-task-dots [aria-current]{background:#172033!important;color:#fff!important}
:root:is([data-board-theme=dark],[data-board-theme=green]) #mb-task-dots{border-color:#4b5872;background:#172033f0}
:root:is([data-board-theme=dark],[data-board-theme=green]) #mb-task-dots button{color:#e8eff8}
:root:is([data-board-theme=dark],[data-board-theme=green]) #mb-task-dots button:hover{background:#2f3c57}
:root:is([data-board-theme=dark],[data-board-theme=green]) #mb-task-dots [data-verdict=ok]{color:#86efac}
:root:is([data-board-theme=dark],[data-board-theme=green]) #mb-task-dots [data-verdict=bad]{color:#ffb4ab}
:root:is([data-board-theme=dark],[data-board-theme=green]) #mb-task-dots [aria-current]{background:#e8eff8!important;color:#172033!important}
@media(max-width:700px){#mb-topic-tasks{left:8px;right:8px;top:auto;bottom:8px;width:auto;max-width:none;height:50dvh;gap:7px;padding:8px 10px 10px}#mb-topic-tasks :is(button,select){min-height:40px}#mb-topic-tasks .mbtt-mark{min-height:38px}}
@media(pointer:coarse){#mb-task-bars .mbta button{width:36px;height:36px}#mb-task-bars .mbf-field{min-height:36px}#mb-task-bars .mbf-field.mbf-plain{height:36px}#mb-task-bars input{font-size:16px}#mb-task-dots button{min-width:36px;height:36px}}
@media(max-width:350px){html:root body.mb1708-mobile.mb669-active #mb1708-drawer .bar>.top,html:root body.mb1708-mobile.mb669-active #mb1708-drawer .bar>.top>.mb18-left-cluster{flex-wrap:wrap!important}html:root body.mb1708-mobile.mb669-active #mb1708-drawer .bar>.top>.mb18-left-cluster{flex:1 1 100%!important}}
@media print{#mb-topic-tasks,#mb-task-bars{display:none!important}}`;
function install(){
 const nav=document.getElementById('mb669-menu');if(!nav)return false;
 document.head.append($('style',{textContent:css}));
 button=$('button',{type:'button',id:'mb-topic-tasks-btn',className:'mb18-pill-btn',textContent:'Задачі'});
 button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','mb-topic-tasks');
 button.onclick=()=>toggle();
 nav.insertBefore(button,nav.querySelector('.mb670-service'));
 const refresh=()=>{const hide=pupil();if(button.hidden!==hide)button.hidden=hide;if(hide&&panel&&!panel.hidden)toggle(false)};
 new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
 refresh();startBars();
 return true;
}

window.mbTaskPanel={putAll};
if(!install()){
 const wait=new MutationObserver(()=>{if(install())wait.disconnect()});
 wait.observe(document.documentElement,{childList:true,subtree:true});
}
})();
