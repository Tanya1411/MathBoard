'use strict';
const qs=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=i=>String(i).padStart(2,'0');
const first=['Не перевіряли','Повністю','Частково','Поки не вдалося','Не вивчали','Бракує даних','Без першої спроби'];
const aid=['Без допомоги','Загальне запитання','Предметна підказка','Показано крок'];
const after=['Не зафіксовано','Повністю','Частково','Поки не вдалося'];
const repeat=['Не перевіряли','Повністю','Частково','Поки не вдалося','Бракує даних'];
const opts={first,aid,after,repeat};
const groups=['','Моделювання','Розв’язування','Аналіз результату'];
const mkeys=['who','when','again','context','good','check','voice','plan'];
function blank(){return {version:'math8-1',meta:Object.fromEntries(mkeys.map(k=>[k,''])),items:T.map(t=>({first:0,aid:0,after:0,repeat:0,note:'',focus:false}))}}
let data=blank(),tab=0,dirty=false,timer;
const seen=x=>[1,2,3].includes(x.first), observed=x=>seen(x)||x.first===6;
function say(t){const el=qs('#message');el.textContent=t;el.hidden=false;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,4200)}
function mark(){dirty=true;progress()}

let index=0, keys=null, board=null;
const topic=['Основа 5–7 класів','Алгебра й задачі','Геометрія'];
const symbol=['','✓','◐','○','–','?','…'];
const choose=qs('#choose');
for(let s=0;s<3;s++){
 const group=document.createElement('optgroup');
 group.label=(s+1)+'. '+topic[s];
 T.slice(s*8,s*8+8).forEach(t=>group.append(new Option(t.label,String(t.id-1))));
 choose.append(group);
}
function ask(message){
 const dialog=qs('#confirm');dialog.querySelector('p').textContent=message;
 dialog.returnValue='cancel';
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>resolve(dialog.returnValue==='ok'),{once:true});
  dialog.showModal();
 });
}
function progress(){
 const rows=data.items, filled=rows.filter(x=>x.first).length;
 qs('#count').textContent='Заповнено '+filled+' з 24 · Повторів '+rows.filter(x=>x.repeat>0&&x.repeat<4).length;
 qs('#fill').style.width=100*filled/24+'%';
 qs('#dirty').textContent=dirty?'Є зміни':'';
 qs('#dirty').toggleAttribute('data-unsaved',dirty);
 qs('#profile').textContent=(data.meta.who.trim()||'Учень')+' · дати й ключі';
 T.forEach((t,i)=>{choose.options[i].textContent=[num(t.id),t.label,symbol[rows[i].first]].join(' ')});
}
function options(key,x){return opts[key].map((t,i)=>'<option value="'+i+'" '+(x[key]===i?'selected':'')+'>'+t+'</option>').join('')}
function select(k,title,x,dis=false){return '<label>'+title+'<select data-k="'+k+'" '+(dis?'disabled':'')+'>'+options(k,x)+'</select></label>'}

function card(t){
 const x=data.items[t.id-1],off=!observed(x),k=keys?.[t.id-1];
 const support=k?'<details class="repeat"><summary>Критерії та підказка</summary><div class="key"><b>Повністю</b><p>'+esc(k.key)+'</p><p><b>Частково</b> · '+esc(k.half)+'</p><p><b>Підказка</b> · '+esc(k.hint)+'</p></div></details>':'';
 return '<article data-id="'+t.id+'"><div class="row"><span class="badge">'+num(t.id)+'</span><small>'+(t.level===8?'8 клас':'Основа')+' · '+groups[t.g]+'</small></div>'+
  '<p class="q">'+esc(t.q)+'</p><button class="publish" data-send="main">На нову сторінку дошки</button>'+support+
  '<details class="repeat"><summary>Повторна задача</summary><p class="q">'+esc(t.alt)+'</p><button class="publish" data-send="repeat">На дошку · повтор</button>'+
  (k?'<details><summary>Відповідь</summary><div class="key">'+esc(k.sol)+'</div></details>':'')+'</details>'+
  '<div class="grid two">'+select('first','Перша спроба',x)+select('aid','Вид допомоги',x,off)+select('after','Після допомоги',x,off||!x.aid)+select('repeat','Самостійний повтор',x,off)+'</div>'+
  '<label class="sp">Спостереження для родини<textarea rows="2" data-k="note" placeholder="Крок, пояснення чи самовиправлення">'+esc(x.note)+'</textarea></label>'+
  '<div class="sp row"><label class="choice"><input type="checkbox" data-k="focus" '+(x.focus?'checked':'')+(off?' disabled':'')+'>Додати до плану</label><small data-advice>'+(x.focus?esc(t.act):'')+'</small></div></article>';
}
function show(n,scroll=true){
 tab=n;all('[data-tab]').forEach(b=>{const active=Number(b.dataset.tab)===n;b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active))});
 qs('#tasks').hidden=n!==0;qs('#finish').hidden=n!==3;
 qs('#report').hidden=qs('#exports').hidden=n!==4;
 board?.wide(n===4);
 if(n===0){
  choose.value=String(index);
  qs('#prev').disabled=index===0;qs('#next').disabled=index===T.length-1;
  qs('#workspace').innerHTML=card(T[index]);
 }
 if(n===3){
  const selected=T.filter(t=>data.items[t.id-1].focus);
  qs('#selected').textContent=selected.length?'Рекомендовані вправи за обраними пріоритетами':'Позначте «Додати до плану» біля 1–3 завдань або запишіть власний план.';
  qs('#goals').innerHTML=selected.map(t=>'<div class="next"><b>№ '+t.id+' · '+esc(t.label)+'</b><p>'+esc(t.act)+'</p></div>').join('');
 }
 if(n===4)report();
 progress();if(scroll)window.scrollTo(0,0);
}
function selectTask(i){if(i>=0&&i<T.length){index=i;show(0)}}
choose.onchange=()=>selectTask(Number(choose.value));
qs('#prev').onclick=()=>selectTask(index-1);
qs('#next').onclick=()=>selectTask(index+1);
const w=qs('#workspace');
w.addEventListener('input',e=>{if(e.target.dataset.k==='note'){data.items[+e.target.closest('article').dataset.id-1].note=e.target.value;mark()}});
w.addEventListener('change',async e=>{
 const el=e.target,k=el.dataset.k;if(!k||k==='note')return;
 const a=el.closest('article'),i=+a.dataset.id-1,x=data.items[i];
 if(k==='focus'){
  if(el.checked&&data.items.filter(x=>x.focus).length>=3){el.checked=false;say('У плані вже три пріоритети. Зніміть одну позначку для заміни.');return}
  x.focus=el.checked;
 }else{
 const v=+el.value;
 if(k==='first'&&[0,4,5].includes(v)&&(x.aid||x.after||x.repeat||x.focus)&&!(await ask('Для цього статусу поля допомоги, повтору і пріоритету будуть очищені. Залишити новий статус?'))){el.value=x.first;return}
 if(k==='aid'&&v===0&&x.after&&!(await ask('Прибрати запис про результат після допомоги?'))){el.value=x.aid;return}
 x[k]=v;
 if(!observed(x)){x.aid=x.repeat=0;x.focus=false}
 if(!x.aid)x.after=0;
 }
 for(const f of a.querySelectorAll('select')){const key=f.dataset.k;f.value=x[key];f.disabled=key==='first'?false:!observed(x)||(key==='after'&&!x.aid)}
 let ch=a.querySelector('[data-k="focus"]');ch.checked=x.focus;ch.disabled=!observed(x);
 a.querySelector('[data-advice]').textContent=x.focus?T[i].act:'';mark()
});
all('[data-meta]').forEach(el=>el.addEventListener('input',()=>{data.meta[el.dataset.meta]=el.value;mark();if(tab===4)report()}));
all('[data-tab]').forEach(b=>b.onclick=()=>show(+b.dataset.tab));
qs('#see').onclick=()=>show(4);

// Only immutable task fields cross the boundary. Never pass a record or criterion.
w.addEventListener('click',e=>{
 const b=e.target.closest('[data-send]');if(!b)return;
 const repeat=b.dataset.send==='repeat',task=T[index];
 if(!board)return say('Відкрийте «Індивідуальне навчання» з меню «Урок» на дошці.');
 try{board.publish(repeat?task.alt:task.q,task.id,repeat)}
 catch(err){say(err.message)}
});
qs('#keys').onclick=()=>qs('#keyInput').click();
qs('#keyInput').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{
  if(file.size>500000)throw Error();
  const value=JSON.parse(await file.text());
  if(value.version!=='math8-keys-1'||!Array.isArray(value.items)||value.items.length!==T.length||
   !value.items.every((k,i)=>k.id===T[i].id&&['key','half','hint','sol'].every(p=>typeof k[p]==='string'&&k[p].length<4000)))throw Error();
  setKeys(value.items);
 }catch{say('Виберіть файл «Математика_8_Ключі.json».')}
};
function setKeys(items){
 keys=items;qs('#forget').hidden=!keys;
 qs('#keyStatus').textContent=keys?'Ключі додано лише для цієї вкладки. Вони не входять до записів і звіту.':'Додайте файл із ключами для вчителя за потреби.';
 qs('#keys').textContent=keys?'Замінити ключі':'Додати ключі';
 qs('#workspace').replaceChildren();
 show(tab,false);
}
qs('#forget').onclick=()=>setKeys(null);
function report(){
 const records=T.map((t,i)=>({...t,...data.items[i]})),m=data.meta,assessed=records.filter(seen),sample=records.filter(observed);
 const done=assessed.filter(x=>x.first===1),confirmed=done.filter(x=>x.repeat===1),ret=sample.filter(x=>x.repeat>0&&x.repeat<4),
 improved=ret.filter(x=>[2,3].includes(x.first)&&x.repeat===1),mixed=ret.filter(x=>x.first===1&&x.repeat!==1),supported=sample.filter(x=>x.first!==1&&x.aid>0&&x.after===1),
 focus=sample.filter(x=>x.focus), un=records.filter(t=>t.first===4),gap=records.filter(t=>t.first===5),pending=records.filter(t=>!t.first);
 const listed=a=>a.map(x=>'№ '+x.id+' «'+esc(x.label)+'»').join(', ');
 const ids=a=>a.map(x=>x.id).join(', ');
 const tag=(l,a)=>a.length?'<p><b>'+l+'</b> '+listed(a)+'.</p>':'';
 const words=(l,v)=>v.trim()?'<div class="short"><h3>'+l+'</h3><p class="lines">'+esc(v.trim())+'</p></div>':'';
 const table=(name,parts)=>'<div class="scroll"><table class="summ"><thead><tr><th>'+name+'</th><th>Спроб</th><th>Повністю</th><th>Частково</th><th>Поки не вдалося</th></tr></thead><tbody>'+parts.map(([n,fn])=>{let r=assessed.filter(fn);return '<tr><td>'+n+'</td><td>'+r.length+'</td>'+[1,2,3].map(g=>'<td>'+(r.length?r.filter(x=>x.first===g).length:'—')+'</td>').join('')+'</tr>'}).join('')+'</tbody></table></div>';
 const title='<div class="brand">МАТЕМАТИКА &nbsp; / &nbsp; 8 КЛАС</div><h1>Індивідуальний звіт</h1><div class="row"><b>'+esc(m.who||'Індивідуальна діагностика')+'</b><span>'+esc(m.when)+'</span></div>'+(m.again?'<p class="muted">Повторна перевірка · '+esc(m.again)+'</p>':'');
 const noData=!sample.length?'<p class="notice rose">Самостійних результатів для висновку поки немає. Потрібні записи про розв’язання.</p>':'';
 let out=title+noData+words('Умови та межі перевірки',m.context);
 if(sample.length){
 out+='<div class="stats">'+[[assessed.length,'Самостійних перших спроб'],[done.length,'Повністю з першої спроби'],[ret.length,'Самостійних повторів'],[confirmed.length,'Повністю в обох спробах']].map(([v,s])=>'<div class="num"><strong>'+v+'</strong>'+s+'</div>').join('')+'</div>';
 if(!assessed.length)out+='<p class="notice rose">Самостійної першої спроби не зафіксовано. Для висновку потрібні додаткові завдання.</p>';
 out+='<section><h2>Що вдалося самостійно</h2>';
 out+=tag('Дві успішні спроби у різних завданнях.',confirmed)+tag('Вдало виконано з першого разу, ще без підтвердженого повтору.',done.filter(x=>!x.repeat||x.repeat===4))+tag('Вдалося при повторній перевірці після часткової чи невдалої першої спроби.',improved)+tag('Є успішний повтор без даних про першу самостійну спробу.',ret.filter(x=>x.first===6&&x.repeat===1));
 if(!done.length&&!ret.some(x=>x.repeat===1))out+='<p>Поки немає записів про повне самостійне виконання. Часткові кроки й роботу з допомогою наведено далі.</p>';
 out+=words('Сильні сторони за спостереженнями вчителя',m.good)+'</section>';
 out+='<section><h2>Результати першої самостійної спроби</h2>'+table('Зміст завдань', [['Основа 5–7 класів',x=>x.level!==8],['Алгебра 8 класу',x=>x.level===8&&x.id<17],['Геометрія 8 класу',x=>x.level===8&&x.id>16]])+'<div style="height:12px"></div>'+table('Провідна дія',groups.slice(1).map((g,k)=>['ГР'+(k+1)+' · '+g,x=>x.g===k+1]))+'<p><small>Обидві таблиці описують ті самі завдання з двох поглядів. Наведено кількість спроб. Пропущені й невивчені теми не знижують результат. Окрема спроба не визначає рівень за цілий розділ.</small></p></section>';
 out+='<section><h2>Де знадобилася підтримка</h2>'+tag('Повністю виконано після допомоги.',supported)+tag('Повторна спроба дала інший результат після успішної першої. Перевірте ще раз.',mixed)+tag('Частково або поки без розв’язання у двох самостійних спробах.',ret.filter(x=>[2,3].includes(x.first)&&x.repeat!==1))+tag('Потрібна друга самостійна спроба.',assessed.filter(x=>x.first!==1&&(!x.repeat||x.repeat===4)));
 if(sample.some(x=>x.aid)&&!supported.length)out+='<p>Види допомоги й результат кожної спроби наведено в деталях за завданнями.</p>';
 if(!sample.some(x=>x.aid))out+='<p>Допомогу в завданнях не зафіксовано.</p>';
 out+=words('Спостереження вчителя',m.check)+words('Погляд учня',m.voice)+'</section>';
 }else{
 out+=words('Спостереження вчителя',m.good)+words('Потребує уточнення',m.check)+words('Погляд учня',m.voice)
 }
 if(focus.length||m.plan.trim()){
 out+='<section><h2>Наступні кроки</h2>'+focus.map(x=>'<div class="next"><b>№ '+x.id+' · '+esc(x.label)+'</b><p>'+esc(x.act)+'</p></div>').join('')+words('План на два тижні й ознака успіху',m.plan)+'</section>';
 }
 if(un.length||gap.length||pending.length||sample.some(t=>t.first===6)){
 out+='<section><h2>Межі діагностики</h2>'+tag('Ще не вивчали.',un)+tag('Бракує даних.',gap)+tag('Без початкової самостійної спроби.',sample.filter(t=>t.first===6))+(pending.length?'<p>Не перевіряли завдання № '+ids(pending)+'.</p>':'')+'</section>';
 }
 const rows=records.filter(x=>observed(x)||x.note.trim());
 if(rows.length){
 out+='<section id="detail"><div class="brand">ДЕТАЛІ &nbsp; / &nbsp; 8 КЛАС</div><h2>Спостереження за завданнями</h2><p class="muted">'+esc(m.who)+(m.who&&m.when?' · ':'')+esc(m.when)+'</p><p><small>Перша спроба й повтор виконуються без допомоги. Тире означає відсутність запису. У стовпчику допомоги подано її вид і результат після неї.</small></p><div class="scroll"><table class="task"><thead><tr><th>Завдання</th><th>Перша спроба</th><th>Допомога та результат</th><th>Повтор</th></tr></thead>';
 out+=rows.map(x=>'<tbody><tr><td><b>'+num(x.id)+'</b> · '+esc(x.label)+'</td><td>'+first[x.first]+'</td><td>'+(x.aid?aid[x.aid]+' · '+after[x.after].toLocaleLowerCase('uk'):'—')+'</td><td>'+(x.repeat?repeat[x.repeat]:'—')+'</td></tr>'+(x.note.trim()?'<tr class="note"><td class="lines" colspan="4">'+esc(x.note.trim())+'</td></tr>':'')+'</tbody>').join('');
 out+='</table></div></section>'
 }
 out+='<p class="muted"><small>Висновки стосуються перевірених дій у зазначених умовах. Це діагностичний опис, без переведення у семестрову оцінку.</small></p>';
 qs('#report').innerHTML=out;
}
function setData(d){
 qs('#report').replaceChildren();qs('#goals').replaceChildren();
 data=d;dirty=false;index=d.items.findIndex(x=>!x.first);if(index<0)index=0;
 qs('#settings').open=false;all('[data-meta]').forEach(e=>e.value=d.meta[e.dataset.meta]);show(0,false);window.scrollTo(0,0)
}
qs('#save').onclick=()=>{
 const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download='Математика_8_записи_'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 dirty=false;progress();say('Перевірте завантаження JSON. Збережіть файл, щоб відкрити записи наступного разу.')
};
qs('#load').onclick=()=>qs('#upload').click();
qs('#upload').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 try{
 if(f.size>2000000)throw Error();
 const d=JSON.parse(await f.text());
 if(d.version!=='math8-1'||!Array.isArray(d.items)||d.items.length!==24||!mkeys.every(k=>typeof d.meta[k]==='string'))throw Error();
 for(const x of d.items){
 if(typeof x.focus!=='boolean'||typeof x.note!=='string'||!Object.keys(opts).every(k=>Number.isInteger(x[k])&&x[k]>=0&&x[k]<opts[k].length))throw Error();
 if(!observed(x)&&(x.aid||x.after||x.repeat||x.focus)||(!x.aid&&x.after))throw Error()
 }
 if(d.items.filter(x=>x.focus).length>3)throw Error();
 if(dirty&&!(await ask('Замінити незбережені записи даними з вибраного файла?')))return;
 const clean=blank();
 for(const field of mkeys)clean.meta[field]=d.meta[field];
 clean.items.forEach((row,i)=>{for(const field of Object.keys(row))row[field]=d.items[i][field]});
 setData(clean);say('Записи відкрито.')
 }catch(err){say('Не вдалося прочитати файл. Оберіть JSON, збережений у цій формі.')}
};

qs('#reset').onclick=async()=>{
 if(await ask('Почати новий запис? Збережіть попередній у файл, якщо хочете продовжити роботу з ним.')){
  setData(blank());qs('#settings').open=true;qs('[data-meta="who"]').focus();
 }
};
qs('#print').onclick=()=>{show(4,false);window.print()};
window.addEventListener('beforeprint',report);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!qs('#confirm').open){e.preventDefault();board?.minimize()}
});
window.connectLearning=api=>{if(board)throw Error();board=api;show(0,false)};
show(0,false);
