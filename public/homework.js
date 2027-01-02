// Teacher's homework: a link for pupils, an error report, saved sets and progress by topic.
(()=>{'use strict';
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(c=>c!==null&&c!==undefined));return el};
const page=hash=>{const u=new URL('./homework.html',location.href);u.search='';u.hash=hash;return u.href};
const date=t=>new Date(t).toLocaleDateString('uk-UA',{day:'numeric',month:'long'});
const plural=(n,one,few,many)=>n+' '+(n%10===1&&n%100!==11?one:n%10>1&&n%10<5&&(n%100<10||n%100>20)?few:many);
const share=(part,all)=>all?Math.round(100*part/all):0;
let box=null,tab='works',step=0,waiting=null;
const call=(action,data={})=>window.mbTeacher.call('homework-'+action,data);
function button(text,action,main=false){
 const b=$('button',{type:'button',textContent:text,className:main?'main':''});
 b.onclick=async()=>{if(b.disabled)return;b.disabled=true;note('');try{await action(b)}catch(e){fail(e)}finally{b.disabled=false}};
 return b;
}
function note(text){if(box)box.querySelector('.mbh-note').textContent=text}
function fail(e){note(e?.plan?e.message+'.':e?.code===401?'Термін входу минув. Увійдіть через Google ще раз.':e?.code===404?'Цього вже немає на сервері.':e?.limit?'Досягнуто ліміту. Видаліть старі роботи.':e?.code===429?'Забагато спроб. Спробуйте трохи згодом.':e?.name==='TypeError'||e?.name==='TimeoutError'?'Немає зв’язку із сервером. Спробуйте ще раз.':e?.message||'Не вдалося виконати дію.');if(e?.limit&&box)window.mbSupport?.offer(box.querySelector('.mbh-note'),box.querySelector('.mbh-note').textContent)}
function body(title,...children){
 box.querySelector('h2').textContent=title;note('');
 box.querySelector('.mbh-body').replaceChildren(...children.filter(Boolean));
}
function dialog(){
 if(!box){
  document.head.append($('style',{textContent:css}));
  box=$('dialog',{id:'mb-homework'});
  box.innerHTML='<header><button type="button" data-back aria-label="Назад" hidden>←</button><h2></h2><button type="button" data-close aria-label="Закрити">×</button></header><div class="mbh-body"></div><p class="mbh-note" role="status"></p>';
  box.querySelector('[data-close]').onclick=()=>box.close();
  box.querySelector('[data-back]').onclick=()=>open();
  for(const type of ['keydown','pointerdown','wheel','paste'])box.addEventListener(type,e=>e.stopPropagation(),{passive:true});
  document.body.append(box);
 }
 if(!box.open)box.showModal();
 box.querySelector('[data-back]').hidden=true;
}
// Pupils' work is stored on the server, so it needs a teacher who can be recognised.
function signedIn(next){
 if(window.mbTeacher?.active())return true;
 body('Домашні роботи',$('p',{textContent:'Щоб учні відкривали роботу за посиланням, а ви бачили їхні відповіді, увійдіть через Google.'}),button('Увійти через Google',()=>{
  box.close();window.mbTeacher.signIn();
  clearInterval(waiting);const until=Date.now()+300000;
  waiting=setInterval(()=>{if(Date.now()>until)return clearInterval(waiting);if(window.mbTeacher.active()&&!document.querySelector('dialog[open]')){clearInterval(waiting);next()}},400);
 },true));
 return false;
}
function linkBox(url,text){
 const field=$('input',{readOnly:true,value:url});field.setAttribute('aria-label','Посилання');field.onclick=()=>field.select();
 return $('div',{className:'mbh-link'},field,button('Копіювати',async b=>{
  try{await navigator.clipboard.writeText(url);b.textContent='Скопійовано'}catch{field.focus();field.select();note('Натисніть Ctrl+C, щоб скопіювати.')}
 },true),$('a',{href:'https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent(text),target:'_blank',rel:'noopener noreferrer',textContent:'Telegram'}));
}
// A task taken from the library names its topic in `ref`; the teacher chooses one for own tasks.
const topicOf=t=>t.topic||String(t.ref||'').split('|')[1]||'';
function topicSelect(value='',none='Без теми'){
 const groups=new Map();
 for(const t of window.mbTopicTasks.topics){if(!groups.has(t.grade))groups.set(t.grade,$('optgroup',{label:t.grade+' клас'}));groups.get(t.grade).append(new Option(t.title,t.title))}
 const select=$('select',{},new Option(none,''),...groups.values());select.value=value;if(select.selectedIndex<0)select.value='';select.setAttribute('aria-label','Тема');return select;
}
const send=t=>({text:t.text,answer:t.answer||'',hint:t.hint||'',topic:topicOf(t),ref:t.ref||'',...(t.fig?{fig:t.fig}:{})});

function create(tasks,done){
 dialog();
 if(!signedIn(()=>create(tasks,done)))return;
 const limit=30,used=tasks.slice(0,limit).map(send),topics=[...new Set(used.map(t=>t.topic).filter(Boolean))];
 const title=$('input',{maxLength:80,value:topics.length===1?topics[0]:'Домашня робота, '+date(Date.now())});title.setAttribute('aria-label','Назва роботи');
 // Own tasks without a topic: the first choice fills the rest, and each can still be changed.
 const bare=used.filter(t=>!t.topic).map(t=>{const select=topicSelect();select.onchange=()=>{t.topic=select.value;for(const x of bare)if(!x.t.topic)x.t.topic=x.select.value=select.value};return {t,select}});
 const list=$('ol',{},...used.map(t=>$('li',{},t.text,bare.find(x=>x.t===t)?.select)));
 const silent=used.filter(t=>!t.answer).length;
 body('Нова домашня робота',$('label',{},'Назва',title),list,
  tasks.length>limit?$('p',{textContent:'В одній роботі може бути до 30 задач, решту не додано.'}):null,
  bare.length?$('p',{textContent:'Оберіть тему власних задач, щоб вони враховувалися в прогресі учня й у розминці.'}):null,
  silent?$('p',{textContent:plural(silent,'задача','задачі','задач')+' без відповіді: їх перевірите ви.'}):null,
  $('div',{className:'mbh-row'},button('Отримати посилання',async()=>{
   const made=await call('create',{title:title.value,tasks:used});done?.();ready(made);
  },true),button('Зберегти як набір',async()=>{await call('set-save',{title:title.value,tasks:used});note('Набір збережено. Він у вкладці «Набори».')})));
}
/* ---------- A test in variants ---------- */
// The same types of tasks with other numbers, each variant with its key. One link: the server gives pupils the variants in turn.
const MOST_TYPES=15;
function test(chosen=[],topic=''){
 dialog();if(!signedIn(()=>test(chosen,topic)))return;
 const lib=window.mbTopicTasks,draw=window.mbFractions.draw,from=new Map([...lib.tests,...lib.topics].map(t=>[t.key,t]));
 const title=$('input',{maxLength:80});title.setAttribute('aria-label','Назва роботи');
 const options=first=>{
  const groups=[$('optgroup',{label:'Готові контрольні'},...lib.tests.map(t=>new Option(t.title,t.key)))];
  for(const g of new Set(lib.topics.map(t=>t.grade)))groups.push($('optgroup',{label:g+' клас'},...lib.topics.filter(t=>t.grade===g).map(t=>new Option(t.title,t.key))));
  return [...first,...groups];
 };
 const base=$('select',{},...options(chosen.length?[new Option('Позначені задачі: '+chosen.length,'')]:[])),more=$('select',{},...options([new Option('Додати ще тему…','')])),count=$('select',{},...[2,3,4].map(n=>new Option(n,n)));
 base.setAttribute('aria-label','Задачі контрольної');more.setAttribute('aria-label','Додати ще тему');count.setAttribute('aria-label','Кількість варіантів');
 base.value=chosen.length?'':from.has(topic)?topic:lib.tests[0].key;
 let first=[],all=[],shown=0,named='';
 const tabs=$('div',{className:'mbh-tabs'}),list=$('ol',{className:'mbh-test'}),about=$('p'),extra=$('p');
 const deal=()=>{all=lib.variants(first,Number(count.value));paint()};
 function paint(){
  shown=Math.min(shown,all.length-1);
  tabs.replaceChildren(...all.map((_,v)=>{const b=$('button',{type:'button',textContent:'Варіант '+(v+1),onclick:()=>{shown=v;paint()}});b.setAttribute('aria-pressed',String(v===shown));return b}));
  list.replaceChildren(...all[shown].map((t,i)=>{
   const off=$('button',{type:'button',textContent:'×',title:'Прибрати з усіх варіантів',onclick:()=>{first.splice(i,1);for(const v of all)v.splice(i,1);paint()}});off.setAttribute('aria-label','Прибрати задачу '+(i+1)+' з усіх варіантів');
   return $('li',{},$('div',{},$('p',{},...draw(t.text)),$('p',{},t.answer?'Відповідь: ':'Перевірите ви: відповіді немає',$('b',{},...draw(t.answer||'')))),off);
  }));
  const same=first.filter((t,i)=>all.every(v=>v[i].text===t.text)).length;
  about.textContent=first.length?plural(first.length,'задача','задачі','задач')+' у кожному варіанті.'+(same?' Однакові в усіх варіантах: '+same+', бо дошка не вміє змінювати числа у власних задачах.':''):'Додайте хоча б одну тему.';
  extra.textContent='';more.disabled=first.length>=MOST_TYPES;
 }
 const add=tasks=>{const room=MOST_TYPES-first.length;first.push(...tasks.slice(0,room).map(t=>({...t})));return tasks.length>room};
 const start=()=>{
  const t=from.get(base.value),next='Контрольна: '+(t?t.title.replace(/ \(урок \d+\)$/,''):date(Date.now()));if(title.value===named)title.value=next;named=next;
  first=[];shown=0;const cut=add(t?lib.generate(t):chosen);deal();if(cut)extra.textContent='У контрольній може бути до '+MOST_TYPES+' задач, решту не додано.';
 };
 base.onchange=start;count.onchange=deal;
 more.onchange=()=>{const t=from.get(more.value);more.value='';if(!t)return;const cut=add(lib.generate(t));deal();if(cut)extra.textContent='У контрольній може бути до '+MOST_TYPES+' задач, решту не додано.'};
 const enough=()=>{if(first.length)return true;note('Додайте хоча б одну тему.');return false};
 body('Контрольна за варіантами',$('div',{className:'mbh-pair'},$('label',{},'Задачі',base),$('label',{},'Варіантів',count)),$('label',{},'Назва',title),tabs,list,more,about,extra,
  $('p',{textContent:'Посилання одне на всіх: учні отримують варіанти по черзі, здають один раз, і дошка сама перевіряє відповіді.'}),
  $('div',{className:'mbh-row'},button('Отримати посилання',async()=>{if(enough())ready(await call('create',{title:title.value,variants:all.map(v=>v.map(send))}))},true),
   button('Інші числа',()=>{first=first.map(t=>t.ref&&lib.similar(t.ref,t.text)||t);deal()}),
   button('Поставити варіант на дошку',()=>{
    if(!enough())return;
    // On the board the mark is seen at once, and a hint would be there too.
    const n=shown+1;if(!window.mbTaskPanel?.putAll(all[shown].map(({hint,...t})=>t),'Варіант '+n+' на дошці.'))return note('Зараз поставити задачі на дошку не можна.');
    box.close();
   })));
 start();
}
// Mock НМТ. The page of the pupil keeps the time, the server checks it.
const typed=(t,v)=>!v?'без відповіді':t.kind==='choice'?v+') '+t.options['АБВГД'.indexOf(v)]:t.kind==='match'?[...v].map((c,i)=>(i+1)+'–'+(c==='-'?'?':c)).join(', '):t.kind==='short'?v.replace('.',',').replace('-','−'):v;
const variants=t=>[...(t.rows||[]).map((r,i)=>(i+1)+' '+r),...(t.options||[]).map((o,i)=>'АБВГД'[i]+') '+o)];
const asText=t=>[t.text,...variants(t)].join('\n');
function exam(){
 dialog();if(!signedIn(()=>exam()))return;
 const nmt=window.mbNmt,title=$('input',{maxLength:80,value:'Пробний НМТ, '+date(Date.now())});title.setAttribute('aria-label','Назва роботи');
 let tasks=[];const list=$('ol'),deal=()=>{tasks=window.mbNmtVariant.variant();list.replaceChildren(...tasks.map(t=>$('li',{},asText(t),$('b',{textContent:'\nВідповідь: '+typed(t,t.answer)}))))};deal();
 body('Пробний НМТ',$('p',{textContent:nmt.count+' завдання за форматом НМТ '+nmt.year+' року: 15 тестових, 3 на відповідність, 4 з короткою відповіддю. Учень має '+nmt.minutes+' хвилин від натискання «Почати», потім робота здається сама. Бали й оцінка за шкалою 100–200 рахуються автоматично.'}),
  $('label',{},'Назва',title),$('details',{},$('summary',{textContent:'Переглянути варіант і відповіді'}),list),
  $('div',{className:'mbh-row'},button('Отримати посилання',async()=>ready(await call('create',{title:title.value,exam:true,tasks})),true),button('Інший варіант',()=>{deal();note('Складено новий варіант.')})));
}
function ready(row){
 body('Посилання готове',$('p',{textContent:'Надішліть учням посилання. Вони впишуть ім’я, '+(row.exam?'натиснуть «Почати» й матимуть '+window.mbNmt.minutes+' хвилин':'розв’яжуть задачі й натиснуть «Здати»')+'.'+(row.variants?' Варіанти: '+row.variants+', дошка роздає їх по черзі. Здати можна лише раз.':'')+' Реєстрація їм не потрібна.'}),
  linkBox(page(row.id),row.title),telegram(row),row.left===undefined?null:$('p',{textContent:(row.exam?'Пробних НМТ':'Домашніх робіт')+' цього місяця залишилося: '+row.left+'.'}),$('div',{className:'mbh-row'},button('Усі роботи',()=>open('works'))));
}
// Pupils connected to the bot get the link in one tap; the bot repeats it before the next lesson.
function telegram(row){
 const place=$('div',{className:'mbh-row'});
 window.mbStudents?.telegramPupils?.().then(list=>{
  if(!list.length)return;
  place.append($('span',{textContent:'Надіслати через бота:'}),...list.map(s=>button(s.name,async b=>{
   const {sent}=await window.mbStudents.sendHomework(s,row);
   if(sent){b.textContent='✓ '+s.name;note('Надіслано. Бот нагадає про роботу перед наступним заняттям.')}else note('Не доставлено: '+s.name+'. Можливо, учень вимкнув бота.');
  })));
 }).catch(()=>{});
 return place;
}
async function open(next){
 if(next)tab=next;
 dialog();if(!signedIn(()=>open()))return;
 const turn=++step;body('Домашні роботи',$('p',{textContent:'Завантаження…'}));
 let d;try{d=await call('list')}catch(e){if(turn===step){body('Домашні роботи',button('Спробувати ще раз',()=>open()));fail(e)}return}
 if(turn!==step)return;
 const views={works:['Роботи',()=>works(d.works)],sets:['Набори',()=>sets(d.sets)],pupils:['Учні',()=>pupils(d.pupils)]};
 const bar=$('div',{className:'mbh-tabs'},...Object.entries(views).map(([id,[name]])=>{const b=$('button',{type:'button',textContent:name});b.setAttribute('aria-pressed',String(id===tab));b.onclick=()=>{tab=id;for(const x of bar.children)x.setAttribute('aria-pressed',String(x===b));show()};return b}));
 const place=$('div',{className:'mbh-list'}),show=()=>place.replaceChildren(...[views[tab][1]()].flat());
 body('Домашні роботи',bar,place,$('div',{className:'mbh-row'},button('Контрольна за варіантами',()=>test()),button('Пробний НМТ',()=>exam())));show();
}
const empty=text=>[$('p',{textContent:text})];
function works(rows){
 if(!rows.length)return empty('Тут будуть ваші роботи. Відкрийте «Задачі», позначте потрібні будиночком і натисніть «Задати додому».');
 const row=r=>$('article',{},$('button',{type:'button',className:'mbh-open',onclick:()=>report(r.id)},$('strong',{textContent:r.title}),$('span',{textContent:plural(r.count,'задача','задачі','задач')+(r.variants?' · варіантів: '+r.variants:'')+' · '+date(r.created)+' · здали: '+r.submitted+(r.wait?' · перевірте: '+r.wait:'')})));
 // The bot makes a work for each pupil who had mistakes; for a group that is many, so they stay folded below the teacher's own.
 const own=rows.filter(r=>!r.again),back=rows.filter(r=>r.again);
 return [...own.map(row),...(back.length?[$('details',{className:'mbh-again'},$('summary',{textContent:'Повторення помилок від бота: '+back.length+' · здали: '+back.filter(r=>r.submitted).length}),$('div',{className:'mbh-list'},...back.map(row)))]:[])];
}
function sets(rows){
 if(!rows.length)return empty('Тут будуть набори задач, які ви збережете, щоб задавати їх різним учням.');
 return rows.map(r=>$('article',{},$('div',{className:'mbh-open'},$('strong',{textContent:r.title}),$('span',{textContent:plural(r.count,'задача','задачі','задач')})),$('div',{className:'mbh-row'},
  button('Задати',async()=>{const set=await call('set-read',{set:r.id}),made=await call('create',{title:set.title,tasks:set.tasks});ready(made)},true),
  button('Видалити',async()=>{if(!await window.mbDialogs.confirm('Видалити набір «'+r.title+'»? Уже задані роботи залишаться.'))return;await call('set-delete',{set:r.id});await open('sets')}))));
}
/* ---------- The result of work that the board cannot check ---------- */
// Homework on a permanent board, on paper or in a photo: the teacher says how many tasks of a topic were right.
async function grade({id='',name='',sid=''}={}){
 dialog();if(!signedIn(()=>grade({id,name,sid})))return;
 let rows;body('Оцінити домашнє',$('p',{textContent:'Завантаження…'}));
 try{rows=(await call('list')).pupils}catch(e){body('Оцінити домашнє',button('Спробувати ще раз',()=>grade({id,name,sid})));return fail(e)}
 const who=$('input',{maxLength:40,value:name}),known=$('datalist',{id:'mbh-pupils'},...rows.map(r=>new Option(r.name)));who.setAttribute('list',known.id);
 const place=$('div',{className:'mbh-list'}),count=(label,value)=>{const n=$('input',{type:'number',min:0,max:100,step:1,inputMode:'numeric',value});n.setAttribute('aria-label',label);return n};
 const line=()=>{const row={topic:topicSelect('','Оберіть тему'),right:count('Правильно',''),total:count('Усього задач','')};
  row.element=$('div',{className:'mbh-grade'},row.topic,$('span',{textContent:'правильно'}),row.right,$('span',{textContent:'з'}),row.total);place.append(row.element);return row};
 const lines=[line()];
 body('Оцінити домашнє',$('label',{},'Учень',who),known,rows.length?$('p',{textContent:'Якщо учень уже здавав роботи за посиланням, оберіть те саме ім’я, щоб результати склалися разом.'}):null,place,
  $('div',{className:'mbh-row'},button('Зберегти',async()=>{
   const used=lines.filter(l=>l.topic.value||l.right.value||l.total.value),topics={};
   if(!who.value.trim())return note('Впишіть ім’я учня.');
   for(const l of used){
    const right=Number(l.right.value),total=Number(l.total.value);
    if(!l.topic.value||l.right.value===''||!Number.isInteger(right)||!Number.isInteger(total)||total<1||total>100||right<0||right>total)return note('Для кожної теми вкажіть, скільки задач правильно і скільки всього.');
    const sum=topics[l.topic.value]??=[0,0];sum[0]+=right;sum[1]+=total;
   }
   if(!used.length)return note('Оберіть тему.');
   // The bot returns the topics with mistakes to the pupil whose work or name this is.
   const same=v=>v.trim().toLocaleLowerCase('uk'),list=window.mbStudents?.pupils?.()||[],known=list.find(s=>s.id===sid),named=list.filter(s=>same(s.name)===same(who.value));
   // A permanent board names its pupil also in a browser that has no list. The server knows who is connected to the bot.
   const target=sid&&!known?.group?sid:named.length===1&&!named[0].group?named[0].id:'';
   const {again}=await call('grade',{...(id?{work:id}:{}),name:who.value,topics,...(target?{sid:target}:{})});
   await open('pupils');note('Результат збережено.'+(again?' Схожі задачі бот надішле учневі '+date(again)+'.':''));
  },true),button('Ще тема',()=>{if(lines.length<10)lines.push(line())})));
}
/* ---------- Warm-up from the weakest topics ---------- */
// A pupil signs homework with any name, so the teacher says once whose results belong to a permanent board.
const WARM='mb-warmup-pupils-v1',ALONE='*';
const warmMemory=()=>{try{return JSON.parse(localStorage.getItem(WARM))||{}}catch{return {}}};
const plainName=v=>v.trim().toLocaleLowerCase('uk');
// The board of a group: whose answers are there, and what they say about each pupil by name.
async function groupTopics(sid){
 const people=await window.mbLasting.answers(sid);if(!people.length)return {names:[],of:()=>({})};
 const saved=await window.mbLasting.work(sid),by=new Map();
 // One pupil may be there twice, from two devices: the newest answer to an exercise counts.
 for(const {name,answers} of people){
  const p=by.get(plainName(name))||{name,answers:{}};by.set(plainName(name),p);
  for(const [key,row] of Object.entries(answers))if(!p.answers[key]||p.answers[key][1]<row[1])p.answers[key]=row;
 }
 const topics=new Map([...by].map(([key,p])=>[key,saved?window.mbExerciseTopicsOf(saved.raw,p.answers):{}]));
 return {names:[...by].filter(([key])=>Object.keys(topics.get(key)).length).map(([,p])=>p.name),of:name=>topics.get(plainName(name))||{}};
}
// Without the board the other results are still worth a warm-up, so a failure gives nothing.
async function groupBoard(sid){
 try{return await groupTopics(sid)}catch(e){console.warn('MathBoard warm-up:',e?.message);return {names:[],of:()=>({})}}
}
// The open board when it belongs to a group: made of pupils in «Учні», or simply answered by several people.
async function groupHere(){
 const sid=window.mbLasting?.sid?.()||'';if(!sid||!window.mbLasting.answers)return null;
 const group=await groupBoard(sid);return window.mbStudents?.pupils?.().find(s=>s.id===sid)?.group||group.names.length>1?{...group,sid}:null;
}
// «Знайди помилку» and «Склади розв’язок» of one pupil, whichever board is open now: on the pupil's own permanent board
// and on the boards of the groups the pupil is in.
async function exercisesOf(name,group=null){
 const list=window.mbStudents?.pupils?.()||[],named=list.filter(s=>plainName(s.name)===plainName(name)),here=group?'':window.mbLasting?.sid?.()||'';
 const sid=named.length===1?named[0].id:named.some(s=>s.id===here)||!named.length?here:'',s=list.find(x=>x.id===sid);
 const own=async()=>{
  if(!sid||s?.group||sid!==here&&!s?.board||!window.mbExerciseTopics)return {};
  try{const saved=await window.mbLasting.work(sid);return saved?window.mbExerciseTopics(saved.raw):{}}catch(e){console.warn('MathBoard warm-up:',e?.message);return {}}
 };
 const groups=sid&&window.mbLasting?.answers?list.filter(g=>g.group&&g.board&&g.id!==group?.sid&&g.members?.includes(sid)):[];
 // On the board of the group the pupil may go by the name from «Учні» or by the one under the homework.
 const pick=g=>{const first=g.of(name);return Object.keys(first).length||!s?first:g.of(s.name)};
 const parts=await Promise.all([own(),...groups.map(async g=>pick(await groupBoard(g.id)))]);
 return [...parts,group?pick(group):{}].reduce(together,{});
}
function together(a,b){const out={...a};for(const [topic,[right,total]] of Object.entries(b)){const [r,t]=out[topic]||[0,0];out[topic]=[r+right,t+total]}return out}
// `alone`: only the exercises of the open board, when its pupil has no results of homework yet.
// `who`: a pupil of the group whose board is open, chosen by name.
async function warmup(key='',alone=false,who=''){
 const say=(...children)=>{dialog();body('Розминка зі слабких тем',...children)};
 if(!window.mbTeacher?.active()){dialog();signedIn(()=>warmup(key));return}
 try{
  const [{pupils:rows},group]=await Promise.all([call('list'),groupHere()]),board=group?'':window.mbLasting?.name()||'',known=warmMemory();
  const find=k=>rows.find(p=>p.key===k);
  if(group&&!key&&!who){
   // Every pupil of a group has own weak topics, so the teacher chooses each time.
   const names=[...group.names,...rows.map(r=>r.name).filter(n=>!group.names.some(g=>plainName(g)===plainName(n)))];
   return names.length?say($('p',{textContent:'Для кого розминка? Помилки у вправах на цій дошці враховано окремо для кожного учня.'}),$('div',{className:'mbh-row'},...names.map(n=>button(n,()=>warmup('',false,n)))))
    :say($('p',{textContent:'Розминка складається за результатами домашніх і вправ на дошці групи. Поки їх немає: учень має здати роботу за посиланням або виконати вправу, або оцініть домашнє самі.'}),$('div',{className:'mbh-row'},button('Оцінити домашнє',()=>grade(),true)));
  }
  const row=key?find(key):who?find(plainName(who)):alone?null:board?find(known[board])||find(plainName(board)):rows.length===1?rows[0]:null;
  const done=row||who||board?await exercisesOf(row?.name||who||board,group):{},some=Object.keys(done).length>0,p=row||(who?{name:who,topics:{}}:some&&(alone||!rows.length||known[board]===ALONE)?{name:board,topics:{}}:null);
  if(!p&&!rows.length)return say($('p',{textContent:'Розминка складається за результатами домашніх і вправ на постійній дошці учня. Поки їх немає: учень має здати роботу за посиланням або виконати вправу, або оцініть домашнє самі.'}),$('div',{className:'mbh-row'},button('Оцінити домашнє',()=>grade({name:window.mbLasting?.name()||''}),true)));
  if(!p)return say($('p',{textContent:'Чиї результати взяти?'+(board?' Для цієї дошки вибір запам’ятається.':'')}),$('div',{className:'mbh-row'},...rows.map(r=>button(r.name,()=>warmup(r.key))),some?button('Лише вправи з цієї дошки',()=>warmup('',true)):null));
  if((key||alone)&&board)try{localStorage.setItem(WARM,JSON.stringify({...known,[board]:key||ALONE}))}catch{}
  const {weak,tasks}=window.mbTopicTasks.warmup(together(p.topics,done));
  if(!tasks.length)return say($('p',{textContent:p.name+': слабких тем немає. У розминку йдуть теми з розділу «Задачі», де правильних відповідей менше ніж 80 %.'}));
  const shown=window.mbTaskPanel?.putAll(tasks,'Розминка, '+p.name+': '+weak.map(w=>w.title+' ('+w.right+' з '+w.total+')').join(', ')+'.'+(weak.some(w=>done[w.title])?' Враховано вправи з дошки.':''));
  if(!shown)return say($('p',{textContent:'Зараз поставити задачі на дошку не можна.'}));
  if(box?.open)box.close();
 }catch(e){say();fail(e)}
}
const rowOf=(rows,name)=>rows.find(r=>r.key===warmMemory()[name])||rows.find(r=>r.key===plainName(name));
// For the map of progress: all results of a pupil.
async function progress(name){const p=rowOf((await call('list')).pupils,name);return {topics:p?.topics||{},works:p?.works||[]}}
// For the summary of a lesson: what the pupil has handed in since the last one, weak topics and homework given meanwhile.
async function results({name,since,from,to}){
 const {pupils:rows,works}=await call('list'),p=rowOf(rows,name);
 return {done:p?p.works.filter(w=>w.at>=since).reverse():[],weak:p?window.mbTopicTasks.warmup(p.topics).weak.map(w=>w.title):[],given:works.filter(w=>w.created>=from&&w.created<to).map(w=>w.title)};
}
function topicBars(topics){
 return $('ul',{className:'mbh-topics'},...Object.entries(topics).sort((a,b)=>a[1][0]/a[1][1]-b[1][0]/b[1][1]).map(([name,[right,total]])=>{
  const p=share(right,total),bar=$('i');bar.style.setProperty('--part',p+'%');bar.className=p>=80?'good':p>=50?'fair':'weak';
  return $('li',{},$('span',{textContent:name}),bar,$('b',{textContent:right+' з '+total}));
 }));
}
function pupils(rows){
 const add=$('div',{className:'mbh-row'},button('Оцінити домашнє',()=>grade()));
 if(!rows.length)return [add,...empty('Тут буде прогрес кожного учня за темами, щойно хтось здасть роботу або ви оціните домашнє самі.')];
 return [add,...rows.map(p=>{
  const place=$('div');
  return $('details',{},$('summary',{},$('strong',{textContent:p.name}),$('span',{textContent:'здано робіт: '+p.works.length})),topicBars(p.topics),$('div',{className:'mbh-row'},
   button('Розминка на дошку',()=>warmup(p.key)),
   button('Посилання для батьків',async()=>{const {token}=await call('parent',{key:p.key});place.replaceChildren($('p',{textContent:'За цим посиланням видно лише прогрес цього учня.'}),linkBox(page('batky='+token),'Прогрес з математики: '+p.name))}),
   button('Видалити учня',async()=>{if(!await window.mbDialogs.confirm('Видалити всі роботи й результати учня «'+p.name+'»? Повернути їх не можна.'))return;await call('pupil-delete',{key:p.key});await open('pupils')})),place);
 })];
}
/* ---------- Photos of the pupil's notebook ---------- */
// A photo is loaded only for the pupil whose work is open, and stays in this window.
const pictures=new Map();
const picture=(id,photo)=>{if(!pictures.has(photo))pictures.set(photo,call('photo-read',{id,photo}).then(d=>d.data).catch(e=>{pictures.delete(photo);throw e}));return pictures.get(photo)};
function photoRow(id,w){
 if(!w.photos?.length)return null;
 return $('div',{className:'mbh-photos'},...w.photos.map((photo,i)=>{
  const img=$('img',{alt:''}),b=$('button',{type:'button',onclick:()=>window.mbNotebook.view(w.photos.map(p=>({name:w.name,load:()=>picture(id,p)})),i)},img);b.setAttribute('aria-label','Відкрити фото '+(i+1)+' із зошита');
  picture(id,photo).then(data=>{img.src=data},()=>{img.replaceWith('Фото '+(i+1))});return b;
 }));
}
async function report(id){
 const turn=++step;let d;try{d=await call('report',{id})}catch(e){return fail(e)}
 if(turn!==step)return;
 const done=d.works.filter(w=>w.submitted),started=d.works.filter(w=>!w.submitted);
 const sign=m=>m===true?['ok','✓','правильно']:m===false?['bad','✗','неправильно']:m===null?['wait','?','перевірте']:['none','–','без відповіді'];
 const wrong=d.tasks.map((t,i)=>({t,i,n:done.filter(w=>w.marks[i]===false||w.marks[i]==='').length})).filter(x=>x.n).sort((a,b)=>b.n-a.n);
 const place=$('div',{className:'mbh-answers'}),its=w=>d.variants?d.variants[w.variant]:d.tasks,variant=w=>d.variants?', варіант '+(w.variant+1):'';
 const detail=w=>{
  const answers=its(w).map((t,i)=>{
   const [kind,,word]=sign(w.marks[i]),set=ok=>button(ok?'Зарахувати':'Не зараховувати',async()=>{w.marks=(await call('mark',{id,pupil:w.id,task:i,ok})).marks;paint();detail(w)});
   if(d.exam){
    const [look,,points]=cells(w)[i];
    return $('div',{className:'mbh-answer '+look},$('p',{textContent:(i+1)+'. '+asText(t)}),$('p',{},$('b',{textContent:typed(t,w.answers[i])}),' · '+points+(look==='ok'?'':' · ключ: '+typed(t,t.answer))),
     look==='ok'?null:$('div',{className:'mbh-row'},button('На дошку',()=>{const number=window.mbTaskBoard?.insert({text:asText(t),answer:t.kind==='short'?typed(t,t.answer):t.answer,ref:t.ref,fig:t.fig});note(number?'Завдання на дошці, № '+number+'.':'Зараз поставити на дошку не можна.')})));
   }
   return $('div',{className:'mbh-answer '+kind},$('p',{},...window.mbFractions.draw((i+1)+'. '+t.text)),$('p',{},$('b',{},...window.mbFractions.draw(w.answers[i]||(w.photos?.length?'без відповіді, дивіться фото':'без відповіді'))),' · '+word,...(t.answer?[' · ключ: ',...window.mbFractions.draw(t.answer)]:[])),
    w.answers[i]||w.photos?.length?$('div',{className:'mbh-row'},w.marks[i]!==true?set(true):null,w.marks[i]!==false?set(false):null):null);
  });
  // After an exam only the mistakes need a look; the rest is one tap away.
  const good=d.exam?answers.filter(a=>a.classList.contains('ok')):[];
  place.replaceChildren(...[$('h3',{textContent:w.name+variant(w)}),photoRow(id,w)].filter(Boolean),...answers.filter(a=>!good.includes(a)),...(good.length?[$('details',{},$('summary',{textContent:'Правильні відповіді: '+good.length}),...good)]:[]));
  place.scrollIntoView({block:'nearest'});
 };
 const table=$('div',{className:'mbh-table'}),nmt=window.mbNmt,got=w=>w.points.reduce((n,p)=>n+p,0);
 const cells=w=>d.exam?w.points.map((p,i)=>{const max=nmt.worth(d.tasks[i].kind),blank=!w.answers[i];return [p===max?'ok':blank?'none':p?'wait':'bad',blank?'–':p,p+' з '+max]}):w.marks.map(sign);
 const total=w=>d.exam?got(w)+' з '+nmt.total+' · '+(nmt.scaled(got(w))??'не складено'):w.marks.filter(m=>m===true).length+' з '+d.tasks.length+(w.tries>1?' · спроба '+w.tries:'');
 // An exam has 22 columns, so its total stands next to the name.
 const order=(list,sum)=>d.exam?[sum,...list]:[...list,sum];
 const paint=()=>table.replaceChildren($('table',{},$('thead',{},$('tr',{},$('th',{textContent:'Учень'}),...order(d.tasks.map((t,i)=>$('th',{textContent:i+1,title:d.variants?'':t.text})),$('th',{textContent:'Разом'})))),
  $('tbody',{},...done.map(w=>$('tr',{},$('th',{},$('button',{type:'button',textContent:w.name+variant(w)+(w.photos?.length?' 📷':''),onclick:()=>detail(w)})),...order(cells(w).map(([kind,text,word])=>{const cell=$('td',{className:kind,textContent:text,title:word});cell.setAttribute('aria-label',word);return cell}),$('td',{textContent:total(w)})))))));
 paint();
 const repeat=()=>{const lib=window.mbTopicTasks,list=wrong.slice(0,10).map(({t})=>t.ref&&lib.similar(t.ref,t.text)||{...t});return list.map((s,i)=>({...s,topic:s.topic||wrong[i].t.topic}))};
 body(d.title,linkBox(page(id),d.title),telegram({id,title:d.title}),
  done.length?table:$('p',{textContent:'Поки ніхто не здав роботу.'}),
  done.length?$('p',{textContent:'Натисніть ім’я, щоб побачити відповіді'+(done.some(w=>w.photos?.length)?' й фото із зошита (📷).':'.')+(wrong.length?' Найбільше помилок у задачах: '+wrong.slice(0,3).map(x=>x.i+1).join(', ')+'.':'')}):null,
  started.length?$('p',{textContent:(d.exam?'Пишуть зараз: ':'Почали, але не здали: ')+started.map(w=>w.name+' ('+(d.exam?'лишилося '+Math.max(0,Math.ceil((w.until-Date.now())/60000))+' хв, ':'')+w.filled+' з '+d.tasks.length+')').join(', ')+'.'}):null,
  place,$('div',{className:'mbh-row'},button('Оновити',()=>report(id)),wrong.length?button('Задати схожі на помилки',()=>create(repeat())):null,
   button('Видалити роботу',async()=>{if(!await window.mbDialogs.confirm('Видалити роботу «'+d.title+'»? Посилання перестане працювати, прогрес учнів залишиться.'))return;await call('delete',{id});await open('works')})));
 box.querySelector('[data-back]').hidden=false;
}
const css=`
#mb-homework{width:min(680px,calc(100vw - 20px));max-width:none;max-height:calc(100dvh - 24px);box-sizing:border-box;padding:16px;border:1px solid var(--line);border-radius:16px;background:var(--panel);color:var(--ink);font:15px/1.45 system-ui,sans-serif;overflow:auto;overscroll-behavior:contain}
#mb-homework::backdrop{background:#0009}
#mb-homework [hidden]{display:none!important}
#mb-homework header{display:flex;align-items:center;gap:8px;margin-bottom:10px}
#mb-homework h2{flex:1;min-width:0;margin:0;font-size:19px;overflow-wrap:anywhere}
#mb-homework h3{margin:8px 0;font-size:16px}
#mb-homework p{margin:8px 0}
#mb-homework header button{border:0;background:none;font-size:22px;width:40px;padding:0}
#mb-homework :where(button,input,select,a){font:inherit;color:inherit;min-height:40px;box-sizing:border-box;border:1px solid var(--line);border-radius:9px;background:var(--bg);padding:6px 12px}
#mb-homework button{cursor:pointer}#mb-homework button:disabled{opacity:.6}
#mb-homework a{display:inline-flex;align-items:center;text-decoration:none}
#mb-homework .main,#mb-homework .mbh-tabs [aria-pressed=true]{background:var(--mm-fill,var(--accent));border-color:var(--mm-fill,var(--accent));color:#fff;font-weight:700}
#mb-homework label{display:grid;gap:4px}
#mb-homework ol{margin:10px 0;padding-left:26px;max-height:34vh;overflow:auto}
#mb-homework ol li{margin:4px 0;white-space:pre-line}
#mb-homework .mbh-pair{display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:8px;margin-bottom:10px}#mb-homework .mbh-pair select{width:100%;min-width:0}
#mb-homework .mbh-test+select{width:100%}
#mb-homework .mbh-test li{border-bottom:1px solid var(--line)}#mb-homework .mbh-test li>div{display:inline-block;vertical-align:top;width:calc(100% - 48px)}#mb-homework .mbh-test li>button{border:0;background:none;width:40px;padding:0;font-size:20px;opacity:.7}#mb-homework .mbh-test p{margin:4px 0;overflow-wrap:anywhere}
#mb-homework details ol li{margin:12px 0}
#mb-homework label+details{margin-top:10px}
#mb-homework :is(.mbh-row,.mbh-tabs,.mbh-link){display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
#mb-homework .mbh-link input{flex:1 1 200px;min-width:0}
#mb-homework .mbh-list{display:grid;gap:8px}
#mb-homework :is(article,details){border:1px solid var(--line);border-radius:11px;padding:10px 12px;background:var(--bg)}
#mb-homework article .mbh-row{margin-bottom:0}
#mb-homework .mbh-open{display:grid;width:100%;text-align:left;border:0;padding:0;background:none}
#mb-homework .mbh-open span,#mb-homework summary span{opacity:.75;font-size:13px}
#mb-homework summary{cursor:pointer;min-height:28px}#mb-homework summary span{margin-left:8px}
#mb-homework li select{display:block;max-width:100%;margin-top:4px}
#mb-homework .mbh-grade{display:flex;flex-wrap:wrap;align-items:center;gap:8px}#mb-homework .mbh-grade select{flex:1 1 220px;min-width:0}#mb-homework .mbh-grade input{width:72px}@media(max-width:560px){#mb-homework .mbh-grade select{flex-basis:100%}}
#mb-homework .mbh-topics{list-style:none;margin:10px 0;padding:0;display:grid;gap:7px}
#mb-homework .mbh-topics li{display:grid;grid-template-columns:minmax(0,1fr) 100px 60px;gap:8px;align-items:center}
#mb-homework .mbh-topics b{text-align:right;font-weight:600;font-size:13px}
#mb-homework .mbh-topics i{height:8px;border-radius:9px;background:linear-gradient(to right,var(--tone) var(--part),color-mix(in srgb,var(--ink) 18%,transparent) 0)}
#mb-homework .good{--tone:#2e9e5b}#mb-homework .fair{--tone:#d99a1c}#mb-homework .weak{--tone:#d8504a}
#mb-homework .mbh-table{overflow-x:auto;border:1px solid var(--line);border-radius:10px}
#mb-homework table{border-collapse:collapse;width:100%}
#mb-homework :is(th,td){padding:4px 8px;text-align:center;border-bottom:1px solid var(--line);white-space:nowrap;font-size:14px}
#mb-homework tr:last-child>*{border-bottom:0}
#mb-homework th:first-child{text-align:left;position:sticky;left:0;background:var(--panel)}
#mb-homework tbody button{border:0;background:none;padding:0;text-decoration:underline;text-underline-offset:3px;font-weight:600}
#mb-homework td.ok{color:#2e9e5b;font-weight:700}#mb-homework td.bad{color:#e0605a;font-weight:700}#mb-homework td.wait{color:#d99a1c;font-weight:700}
#mb-homework .mbh-answer{border-left:4px solid var(--line);padding:2px 0 2px 10px;margin:10px 0}
#mb-homework .mbh-answer.ok{border-color:#2e9e5b}#mb-homework .mbh-answer.bad{border-color:#d8504a}#mb-homework .mbh-answer.wait{border-color:#d99a1c}
#mb-homework .mbh-answer p{margin:3px 0;white-space:pre-line;overflow-wrap:anywhere}
#mb-homework .mbh-photos{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
#mb-homework .mbh-photos button{width:108px;height:144px;padding:0;overflow:hidden}
#mb-homework .mbh-photos img{width:100%;height:100%;object-fit:cover;display:block}#mb-homework .mbh-photos img:not([src]){visibility:hidden}
#mb-homework .mbh-note:empty{display:none}
#mb-homework .mbh-note{color:var(--ink);font-weight:600}
#mb-homework :focus-visible{outline:2px solid var(--accent);outline-offset:2px}`;
window.mbHomework={open:()=>open('works'),create,exam,test,warmup,grade,results,progress,groupTopics,topicSelect};
})();
