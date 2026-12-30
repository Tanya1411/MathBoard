// The teacher's plan: what is used, what a reached limit means, and the owner's tools. The server decides.
(()=>{'use strict';
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.flat().filter(c=>c!==null&&c!==undefined));return el};
const date=t=>new Date(t).toLocaleDateString('uk-UA',{day:'numeric',month:'long',year:'numeric'});
const ROWS={boards:'Постійні дошки учнів і груп',homework:'Домашні роботи цього місяця',exam:'Пробний НМТ цього місяця',minutes:'Групове відео цього місяця, хв'};
const renewal=plan=>{const [y,m]=plan.month.split('-').map(Number);return new Date(y,m,1).toLocaleDateString('uk-UA',{day:'numeric',month:'long'})};
const refusals={
 boards:p=>['Місця для нової дошки немає','За вашим планом можна мати постійних дошок: '+p.max.boards+'. Усі дошки, які вже є, працюють далі. Щоб звільнити місце, видаліть непотрібний запис у списку «Учні».'],
 homework:p=>['Домашні роботи цього місяця закінчилися','За вашим планом можна створити робіт за місяць: '+p.max.homework+'. Уже надіслані роботи учні здають як завжди. Нові можна буде створити '+renewal(p)+'.'],
 exam:p=>['Пробний НМТ цього місяця вже використано','За вашим планом можна створити пробних НМТ за місяць: '+p.max.exam+'. Уже створений учні проходять як завжди. Новий можна буде створити '+renewal(p)+'.'],
 minutes:p=>['Хвилини групового відео закінчилися','Цього місяця використано '+p.used.minutes+' хв із '+p.max.minutes+'. Час рахується за кожного учасника. Відео з одним учнем працює напряму й не обмежене. Групове відео знову буде доступне '+renewal(p)+', а до того групу можна зібрати в Google Meet.'],
 blocked:()=>['Акаунт обмежено','Нові спільні дошки, домашні роботи й посилання зараз створити не можна. Ваші дошки відкриваються та завантажуються як раніше. Напишіть нам, щоб з’ясувати причину.']
};
const names={free:()=>'Безкоштовний план',trial:p=>'Пробний період без обмежень до '+date(p.until),full:p=>p.grace?'Підписка закінчилася, усе працює до '+date(p.grace):'Підписка до '+date(p.until),unlimited:()=>'Без обмежень'};
let box=null,job=0;
function body(title,...children){
 if(!box){
  document.head.append($('style',{textContent:css}));
  box=$('dialog',{id:'mb-limits'});box.dataset.mb664Ready='1';
  box.innerHTML='<header><h2></h2><button type="button" data-close aria-label="Закрити">×</button></header><div class="mbl-body"></div><p class="mbl-note" role="status"></p>';
  box.querySelector('[data-close]').onclick=()=>box.close();
  for(const type of ['keydown','pointerdown','wheel','paste'])box.addEventListener(type,e=>e.stopPropagation(),{passive:true});
  document.body.append(box);
 }
 if(!box.open)box.showModal();
 box.querySelector('h2').textContent=title;note('');box.querySelector('.mbl-body').replaceChildren(...children.flat().filter(Boolean));
}
function note(text){box.querySelector('.mbl-note').textContent=text}
function button(text,action,main){
 const b=$('button',{type:'button',textContent:text,className:main?'main':''});
 b.onclick=async()=>{if(b.disabled)return;b.disabled=true;note('');try{await action(b)}catch(e){note(e?.code===404?'Такого коду немає. Можливо, вчитель ще не відкривав свій план.':e?.code===400?'Перевірте код.':e?.message||'Не вдалося. Спробуйте ще раз.')}finally{b.disabled=false}};
 return b;
}
function rows(plan){
 return $('ul',{className:'mbl-rows'},Object.entries(ROWS).map(([id,name])=>{
  const max=plan.max[id],used=plan.used[id],li=$('li',{},$('span',{textContent:name}),$('b',{textContent:max===null?String(used):used+' з '+max}));
  if(max!==null){const line=$('i');line.style.setProperty('--part',Math.min(100,Math.round(100*used/max))+'%');line.dataset.full=String(used>=max);li.append(line)}
  return li;
 }),$('li',{},$('span',{textContent:'Повтор уроку'}),$('b',{textContent:plan.plan==='free'?'останній урок':'усі збережені'})));
}
function support(plan,about){
 const text=(about?about+'. ':'')+'Код для підтримки: '+plan.code;
 return [$('div',{className:'mbl-row'},button('Написати в підтримку',()=>window.mbSupport.open(text),!!about),button('Скопіювати код',async b=>{
  try{await navigator.clipboard.writeText(plan.code);b.textContent='Скопійовано'}catch{note('Ваш код: '+plan.code)}
 })),$('p',{className:'mbl-small'},'Код для підтримки: ',$('b',{textContent:plan.code}),'. За ним ми знайдемо ваш план і зможемо додати ліміт.')];
}
function refused(plan){
 job++;const [title,text]=refusals[plan.what](plan);
 body(title,$('p',{textContent:text}),plan.what==='blocked'?null:rows(plan),support(plan,title));
}
async function open(){
 const turn=++job;body('Мій план',$('p',{textContent:'Завантаження…'}));
 let plan;try{plan=await window.mbTeacher.call('plan-state')}catch(e){if(turn===job)body('Мій план',$('p',{textContent:e?.message||'Немає зв’язку.'}),button('Спробувати ще раз',open));return}
 if(turn!==job)return;
 body('Мій план',$('p',{},$('b',{textContent:plan.blocked?'Акаунт обмежено':names[plan.plan](plan)})),rows(plan),
  $('p',{textContent:'Без обмежень: дошка, спільні уроки, розклад, нагадування і відео з одним учнем. Учні нічого не платять. Місячні лічильники оновляться '+renewal(plan)+'.'}),
  support(plan),plan.owner?manage():null);
}

/* ---------- The owner of the site ---------- */
function manage(){
 const field=$('input',{placeholder:'MB-XXXXX-XXXXX',maxLength:20,autocomplete:'off',spellcheck:false}),place=$('div');field.setAttribute('aria-label','Код учителя');
 const ask=async set=>{const code=field.value,plan=await window.mbTeacher.call('plan-admin',{code,...(set?{set}:{})});if(code===field.value)show(plan)};
 const find=button('Знайти',()=>ask(),true);field.oninput=()=>place.replaceChildren();field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find.click()}};
 function show(plan){
  const act=(text,set)=>button(text,async()=>{await ask(set);note('Збережено.')});
  const until=months=>{const d=new Date(plan.plan==='full'&&plan.until>Date.now()?plan.until:Date.now());d.setMonth(d.getMonth()+months);return {plan:'full',until:d.getTime()}};
  place.replaceChildren($('p',{},$('b',{textContent:(plan.blocked?'Заблоковано. ':'')+names[plan.plan](plan)}),$('br'),'Перший вхід: '+date(plan.first)),rows(plan),
   $('p',{textContent:'Змінити план'}),$('div',{className:'mbl-row'},act('Підписка +1 місяць',until(1)),act('Підписка +1 рік',until(12)),act('Без обмежень',{plan:'unlimited'}),act('Безкоштовний',{plan:'free'})),
   $('p',{textContent:'Додати до ліміту'}),$('div',{className:'mbl-row'},act('+5 дошок',{add:'boards',n:5}),act('+10 домашніх',{add:'homework',n:10}),act('+1 НМТ',{add:'exam',n:1}),act('+120 хв відео',{add:'minutes',n:120})),
   $('p',{className:'mbl-small',textContent:'Дошки додаються назавжди, решта діє до кінця місяця.'}),
   $('div',{className:'mbl-row'},button(plan.blocked?'Розблокувати':'Заблокувати',async()=>{
    if(!plan.blocked&&!await window.mbDialogs.confirm('Заблокувати цього вчителя? Нових спільних дошок і робіт він не створить, свої дошки відкриватиме як раніше.'))return;
    await ask({blocked:!plan.blocked});note('Збережено.');
   })));
 }
 return $('section',{className:'mbl-owner'},$('h3',{textContent:'Керування вчителями'}),$('p',{textContent:'Вставте код, який надіслав учитель.'}),$('div',{className:'mbl-row'},field,find),place);
}
const css=`
#mb-limits{width:min(520px,calc(100vw - 20px));max-width:none;max-height:calc(100dvh - 24px);box-sizing:border-box;padding:16px;border:1px solid var(--line);border-radius:16px;background:var(--panel);color:var(--ink);font:15px/1.45 system-ui,sans-serif;overflow:auto;overscroll-behavior:contain}
#mb-limits::backdrop{background:#0009}
#mb-limits header{display:flex;align-items:center;gap:8px}
#mb-limits h2{flex:1;min-width:0;margin:0;font-size:19px}
#mb-limits h3{margin:0 0 6px;font-size:16px}
#mb-limits p{margin:10px 0}#mb-limits .mbl-note:empty{display:none}
#mb-limits :where(button,input){font:inherit;color:inherit;min-height:40px;box-sizing:border-box;border:1px solid var(--line);border-radius:9px;background:var(--bg);padding:6px 12px}
#mb-limits button{cursor:pointer}#mb-limits button:disabled{opacity:.6}
#mb-limits header button{border:0;background:none;font-size:22px;width:40px;padding:0}
#mb-limits .main{background:var(--mm-fill,var(--accent));border-color:var(--mm-fill,var(--accent));color:#fff;font-weight:700}
#mb-limits .mbl-row{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}#mb-limits .mbl-row input{flex:1 1 180px;min-width:0}
#mb-limits .mbl-rows{list-style:none;margin:12px 0;padding:0;display:grid;gap:10px}
#mb-limits .mbl-rows li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px}
#mb-limits .mbl-rows i{grid-column:1/-1;height:6px;border-radius:9px;background:linear-gradient(to right,#2e9e5b var(--part),color-mix(in srgb,var(--ink) 18%,transparent) 0)}
#mb-limits .mbl-rows i[data-full=true]{background:#d99a1c}
#mb-limits .mbl-small{font-size:13px;opacity:.8}
#mb-limits .mbl-owner{border-top:1px solid var(--line);margin-top:16px;padding-top:14px}`;
window.mbLimits=Object.freeze({open,refused,text:plan=>refusals[plan.what]?.(plan)[0]||'Не вдалося виконати дію.'});
})();
