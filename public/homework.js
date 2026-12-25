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
function fail(e){note(e?.code===401?'Термін входу минув. Увійдіть через Google ще раз.':e?.code===404?'Цього вже немає на сервері.':e?.code===429?'Досягнуто ліміту. Видаліть старі роботи або спробуйте пізніше.':e?.name==='TypeError'||e?.name==='TimeoutError'?'Немає зв’язку із сервером. Спробуйте ще раз.':e?.message||'Не вдалося виконати дію.')}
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
const send=t=>({text:t.text,answer:t.answer||'',hint:t.hint||'',topic:t.topic||'',ref:t.ref||'',...(t.fig?{fig:t.fig}:{})});

function create(tasks,done){
 dialog();
 if(!signedIn(()=>create(tasks,done)))return;
 const limit=30,used=tasks.slice(0,limit).map(send),topics=[...new Set(used.map(t=>t.topic).filter(Boolean))];
 const title=$('input',{maxLength:80,value:topics.length===1?topics[0]:'Домашня робота, '+date(Date.now())});title.setAttribute('aria-label','Назва роботи');
 const list=$('ol',{},...used.map(t=>$('li',{textContent:t.text})));
 const silent=used.filter(t=>!t.answer).length;
 body('Нова домашня робота',$('label',{},'Назва',title),list,
  tasks.length>limit?$('p',{textContent:'В одній роботі може бути до 30 задач, решту не додано.'}):null,
  silent?$('p',{textContent:plural(silent,'задача','задачі','задач')+' без відповіді: їх перевірите ви.'}):null,
  $('div',{className:'mbh-row'},button('Отримати посилання',async()=>{
   const made=await call('create',{title:title.value,tasks:used});done?.();ready(made);
  },true),button('Зберегти як набір',async()=>{await call('set-save',{title:title.value,tasks:used});note('Набір збережено. Він у вкладці «Набори».')})));
}
function ready(row){
 body('Посилання готове',$('p',{textContent:'Надішліть учням посилання. Вони впишуть ім’я, розв’яжуть задачі й натиснуть «Здати». Реєстрація їм не потрібна.'}),
  linkBox(page(row.id),row.title),telegram(row),$('div',{className:'mbh-row'},button('Усі роботи',()=>open('works'))));
}
// Pupils connected to the bot get the link in one tap; the bot repeats it before the next lesson.
function telegram(row){
 const place=$('div',{className:'mbh-row'});
 window.mbStudents?.telegramPupils?.().then(list=>{
  if(!list.length)return;
  place.append($('span',{textContent:'Надіслати через бота:'}),...list.map(s=>button(s.name,async b=>{
   const {sent}=await window.mbStudents.sendHomework(s.id,row);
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
 body('Домашні роботи',bar,place);show();
}
const empty=text=>[$('p',{textContent:text})];
function works(rows){
 if(!rows.length)return empty('Тут будуть ваші роботи. Відкрийте «Задачі», позначте потрібні будиночком і натисніть «Задати додому».');
 return rows.map(r=>$('article',{},$('button',{type:'button',className:'mbh-open',onclick:()=>report(r.id)},$('strong',{textContent:r.title}),$('span',{textContent:plural(r.count,'задача','задачі','задач')+' · '+date(r.created)+' · здали: '+r.submitted+(r.wait?' · перевірте: '+r.wait:'')}))));
}
function sets(rows){
 if(!rows.length)return empty('Тут будуть набори задач, які ви збережете, щоб задавати їх різним учням.');
 return rows.map(r=>$('article',{},$('div',{className:'mbh-open'},$('strong',{textContent:r.title}),$('span',{textContent:plural(r.count,'задача','задачі','задач')})),$('div',{className:'mbh-row'},
  button('Задати',async()=>{const set=await call('set-read',{set:r.id}),made=await call('create',{title:set.title,tasks:set.tasks});ready(made)},true),
  button('Видалити',async()=>{if(!await window.mbDialogs.confirm('Видалити набір «'+r.title+'»? Уже задані роботи залишаться.'))return;await call('set-delete',{set:r.id});await open('sets')}))));
}
function topicBars(topics){
 return $('ul',{className:'mbh-topics'},...Object.entries(topics).sort((a,b)=>a[1][0]/a[1][1]-b[1][0]/b[1][1]).map(([name,[right,total]])=>{
  const p=share(right,total),bar=$('i');bar.style.setProperty('--part',p+'%');bar.className=p>=80?'good':p>=50?'fair':'weak';
  return $('li',{},$('span',{textContent:name}),bar,$('b',{textContent:right+' з '+total}));
 }));
}
function pupils(rows){
 if(!rows.length)return empty('Тут буде прогрес кожного учня за темами, щойно хтось здасть роботу.');
 return rows.map(p=>{
  const place=$('div');
  return $('details',{},$('summary',{},$('strong',{textContent:p.name}),$('span',{textContent:'здано робіт: '+p.works.length})),topicBars(p.topics),$('div',{className:'mbh-row'},
   button('Посилання для батьків',async()=>{const {token}=await call('parent',{key:p.key});place.replaceChildren($('p',{textContent:'За цим посиланням видно лише прогрес цього учня.'}),linkBox(page('batky='+token),'Прогрес з математики: '+p.name))}),
   button('Видалити учня',async()=>{if(!await window.mbDialogs.confirm('Видалити всі роботи й результати учня «'+p.name+'»? Повернути їх не можна.'))return;await call('pupil-delete',{key:p.key});await open('pupils')})),place);
 });
}
async function report(id){
 const turn=++step;let d;try{d=await call('report',{id})}catch(e){return fail(e)}
 if(turn!==step)return;
 const done=d.works.filter(w=>w.submitted),started=d.works.filter(w=>!w.submitted);
 const sign=m=>m===true?['ok','✓','правильно']:m===false?['bad','✗','неправильно']:m===null?['wait','?','перевірте']:['none','–','без відповіді'];
 const wrong=d.tasks.map((t,i)=>({t,i,n:done.filter(w=>w.marks[i]===false||w.marks[i]==='').length})).filter(x=>x.n).sort((a,b)=>b.n-a.n);
 const place=$('div',{className:'mbh-answers'});
 const detail=w=>{
  place.replaceChildren($('h3',{textContent:w.name}),...d.tasks.map((t,i)=>{
   const [kind,,word]=sign(w.marks[i]),set=ok=>button(ok?'Зарахувати':'Не зараховувати',async()=>{w.marks=(await call('mark',{id,pupil:w.id,task:i,ok})).marks;paint();detail(w)});
   return $('div',{className:'mbh-answer '+kind},$('p',{textContent:(i+1)+'. '+t.text}),$('p',{},$('b',{textContent:w.answers[i]||'без відповіді'}),' · '+word+(t.answer?' · ключ: '+t.answer:'')),
    w.answers[i]?$('div',{className:'mbh-row'},w.marks[i]!==true?set(true):null,w.marks[i]!==false?set(false):null):null);
  }));
  place.scrollIntoView({block:'nearest'});
 };
 const table=$('div',{className:'mbh-table'});
 const paint=()=>table.replaceChildren($('table',{},$('thead',{},$('tr',{},$('th',{textContent:'Учень'}),...d.tasks.map((t,i)=>$('th',{textContent:i+1,title:t.text})),$('th',{textContent:'Разом'}))),
  $('tbody',{},...done.map(w=>$('tr',{},$('th',{},$('button',{type:'button',textContent:w.name,onclick:()=>detail(w)})),...w.marks.map(m=>{const [kind,text,word]=sign(m),cell=$('td',{className:kind,textContent:text,title:word});cell.setAttribute('aria-label',word);return cell}),$('td',{textContent:w.marks.filter(m=>m===true).length+' з '+d.tasks.length+(w.tries>1?' · спроба '+w.tries:'')}))))));
 paint();
 const repeat=()=>{const lib=window.mbTopicTasks,list=wrong.slice(0,10).map(({t})=>t.ref&&lib.similar(t.ref,t.text)||{...t});return list.map((s,i)=>({...s,topic:s.topic||wrong[i].t.topic}))};
 body(d.title,linkBox(page(id),d.title),telegram({id,title:d.title}),
  done.length?table:$('p',{textContent:'Поки ніхто не здав роботу.'}),
  done.length?$('p',{textContent:'Натисніть ім’я, щоб побачити відповіді.'+(wrong.length?' Найбільше помилок у задачах: '+wrong.slice(0,3).map(x=>x.i+1).join(', ')+'.':'')}):null,
  started.length?$('p',{textContent:'Почали, але не здали: '+started.map(w=>w.name+' ('+w.filled+' з '+d.tasks.length+')').join(', ')+'.'}):null,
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
#mb-homework :where(button,input,a){font:inherit;color:inherit;min-height:40px;box-sizing:border-box;border:1px solid var(--line);border-radius:9px;background:var(--bg);padding:6px 12px}
#mb-homework button{cursor:pointer}#mb-homework button:disabled{opacity:.6}
#mb-homework a{display:inline-flex;align-items:center;text-decoration:none}
#mb-homework .main,#mb-homework .mbh-tabs [aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--bg);font-weight:700}
#mb-homework label{display:grid;gap:4px}
#mb-homework ol{margin:10px 0;padding-left:26px;max-height:34vh;overflow:auto}
#mb-homework ol li{margin:4px 0;white-space:pre-line}
#mb-homework :is(.mbh-row,.mbh-tabs,.mbh-link){display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
#mb-homework .mbh-link input{flex:1 1 200px;min-width:0}
#mb-homework .mbh-list{display:grid;gap:8px}
#mb-homework :is(article,details){border:1px solid var(--line);border-radius:11px;padding:10px 12px;background:var(--bg)}
#mb-homework article .mbh-row{margin-bottom:0}
#mb-homework .mbh-open{display:grid;width:100%;text-align:left;border:0;padding:0;background:none}
#mb-homework .mbh-open span,#mb-homework summary span{opacity:.75;font-size:13px}
#mb-homework summary{cursor:pointer;min-height:28px}#mb-homework summary span{margin-left:8px}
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
#mb-homework .mbh-note:empty{display:none}
#mb-homework .mbh-note{color:var(--ink);font-weight:600}
#mb-homework :focus-visible{outline:2px solid var(--accent);outline-offset:2px}`;
window.mbHomework={open:()=>open('works'),create};
})();
