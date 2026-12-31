// The pupil's homework page and the parents' progress page. No account is needed:
// the link opens the work, and a private key in this browser continues it.
(()=>{'use strict';
const nmt=window.mbNmt,lib=window.mbTopicTasks,checker=window.mbTaskCheck,main=document.getElementById('main'),heading=document.getElementById('title');
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(c=>c!==null&&c!==undefined));return el};
const plural=(n,one,few,many)=>n+' '+(n%10===1&&n%100!==11?one:n%10>1&&n%10<5&&(n%100<10||n%100>20)?few:many);
async function call(action,data,path='',wait=15000){
 let r;try{r=await fetch(window.MB_ROOMS_CONFIG.endpoint+'/api/rooms'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,action:'homework-'+action}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(wait)})}
 catch{throw Object.assign(Error('Немає зв’язку. Перевірте інтернет і спробуйте ще раз.'),{code:0})}
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Object.assign(Error(r.status===429?'Забагато запитів. Зачекайте хвилину.':'Не вдалося виконати дію. Спробуйте ще раз.'),{code:r.status});
 return d;
}
const show=(...children)=>main.replaceChildren(...children.filter(Boolean));
const message=(title,text,action)=>show($('section',{className:'card'},$('h2',{textContent:title}),$('p',{textContent:text}),action||null));

function picture(fig){
 const NS='http://www.w3.org/2000/svg',make=(tag,attrs,text)=>{const el=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(text!==undefined)el.textContent=text;return el};
 const xs=[],ys=[],see=(x,y)=>{xs.push(x);ys.push(y)};
 for(const [a,b,c,d] of fig.l){see(a,b);see(c,d)}
 for(const [x,y,rx,ry] of fig.e){see(x-rx,y-ry);see(x+rx,y+ry)}
 for(const [x,y,t] of fig.t){const half=t.length*4.5;see(x-half,y-10);see(x+half,y+10)}
 if(!xs.length)return null;
 const x=Math.min(...xs)-6,y=Math.min(...ys)-6,w=Math.max(...xs)-x+6,h=Math.max(...ys)-y+6;
 const svg=make('svg',{viewBox:[x,y,w,h].join(' '),width:Math.round(w*1.3),height:Math.round(h*1.3),role:'img','aria-label':'Рисунок до задачі. Підписи: '+(fig.t.map(t=>t[2]).join(', ')||'немає')});
 const stroke=dash=>({stroke:'currentColor','stroke-width':1.6,fill:'none',...(dash?{'stroke-dasharray':'5 4'}:{})});
 for(const [x1,y1,x2,y2,dash] of fig.l)svg.append(make('line',{x1,y1,x2,y2,...stroke(dash)}));
 for(const [cx,cy,rx,ry,dash] of fig.e)svg.append(make('ellipse',{cx,cy,rx:Math.abs(rx),ry:Math.abs(ry),...stroke(dash)}));
 for(const [tx,ty,t] of fig.t)svg.append(make('text',{x:tx,y:ty,'text-anchor':'middle','dominant-baseline':'central','font-size':14,fill:'currentColor'},t));
 return svg;
}
// Stars and a sticker for every work that is handed in.
const stickers=['🦊','🚀','🐙','🦉','🌵','🐳','🍀','🦖','🎈','🐝','🌈','🏆','🦄','🐢','🍉','⚡'];
const starsFor=(right,total)=>right/total>=.9?3:right/total>=.6?2:right?1:0;
const sticker=text=>stickers[[...text].reduce((n,c)=>(n*31+c.codePointAt(0))>>>0,7)%stickers.length];
const stars=n=>'★'.repeat(n)+'☆'.repeat(3-n);

const signs=['/','√','²','³','−','°','π',';','≤','≥','<','>','∞'];
let active=null;
function insert(sign){
 const f=active;if(!f?.isConnected||f.readOnly)return;
 const [a,b]=[f.selectionStart??f.value.length,f.selectionEnd??f.value.length];
 f.setRangeText(sign,a,b,'end');f.focus();f.dispatchEvent(new Event('input',{bubbles:true}));
}
function taskCard(task,i,value,onInput){
 const input=$('input',{type:'text',value,maxLength:120,placeholder:'Відповідь',autocomplete:'off',spellcheck:false});
 input.setAttribute('aria-label','Відповідь до задачі '+(i+1));input.setAttribute('autocapitalize','off');
 const keys=$('div',{className:'keys',hidden:true},...signs.map(s=>{const b=$('button',{type:'button',textContent:s});b.onpointerdown=e=>e.preventDefault();b.onclick=()=>insert(s);return b}));
 const badge=$('p',{className:'badge',hidden:true}),hint=$('p',{className:'hint',hidden:true,textContent:task.hint||''});badge.setAttribute('role','status');
 const card=$('section',{className:'card'},$('p',{className:'text'},$('b',{textContent:(i+1)+'. '}),task.text.replace(/√\[4\]/g,'∜')),task.fig?picture(task.fig):null,
  $('div',{className:'answer'},input,task.hint?$('button',{type:'button',textContent:'Підказка',onclick:()=>{hint.hidden=!hint.hidden}}):null),keys,hint,badge);
 input.onfocus=()=>{active=input;for(const k of document.querySelectorAll('.keys'))k.hidden=k!==keys};
 input.oninput=()=>{setMark('');onInput(input.value)};
 function setMark(m){
  const [kind,text]=m===true?['ok','✓ Правильно']:m===false?['bad','✗ Поки що неправильно. Спробуйте ще раз.']:m===null?['wait',input.value.trim()?'Учитель перевірить цю відповідь':'Учитель перевірить за фото']:['',''];
  card.dataset.mark=kind;badge.className='badge '+kind;badge.textContent=text;badge.hidden=!text;
 }
 return {card,input,setMark};
}

// One task of a mock НМТ. Without `onInput` it only shows the answer that was given.
function examCard(task,i,value,onInput){
 const letters=[...nmt.letters],name='Завдання '+(i+1),say=v=>v.replace(/√\[4\]/g,'∜');
 const card=$('section',{className:'card'},$('p',{className:'text'},$('b',{textContent:(i+1)+'. '}),say(task.text)),task.fig?picture(task.fig):null);
 card.tabIndex=-1;
 if(task.kind==='choice'){
  const group=$('div',{className:'options'},...letters.map((c,n)=>{
   const input=$('input',{type:'radio',name:'q'+i,value:c,checked:value===c,disabled:!onInput});input.onchange=()=>onInput(c);
   return $('label',{},input,$('b',{textContent:c}),$('span',{textContent:say(task.options[n])}));
  }));
  group.setAttribute('role','radiogroup');group.setAttribute('aria-label',name);card.append(group);
 }else if(task.kind==='match'){
  const now=[...(value||'---')],grid=$('div',{className:'grid'}),paint=()=>{for(const b of grid.querySelectorAll('button'))b.setAttribute('aria-pressed',String(now[b.dataset.row]===b.textContent))};
  // One mark in a row and in a column, as on the exam: a letter moves from another row.
  task.rows.forEach((row,r)=>grid.append($('p',{},$('b',{textContent:(r+1)+' '}),say(row)),$('div',{className:'letters'},...letters.map(c=>{
   const b=$('button',{type:'button',textContent:c,disabled:!onInput});b.dataset.row=r;b.setAttribute('aria-label','Рядок '+(r+1)+', '+c);
   b.onclick=()=>{const on=now[r]===c;now.forEach((v,k)=>{if(v===c)now[k]='-'});now[r]=on?'-':c;paint();onInput(now.join('')==='---'?'':now.join(''))};return b;
  }))));
  paint();card.append($('ul',{className:'variants'},...letters.map((c,n)=>$('li',{},$('b',{textContent:c}),' '+say(task.options[n])))),grid);
 }else{
  const input=$('input',{type:'text',inputMode:'text',value:value.replace('.',',').replace('-','−'),maxLength:16,placeholder:'Число, наприклад −2,5',autocomplete:'off',disabled:!onInput}),warn=$('p',{className:'soft'});warn.setAttribute('role','status');
  input.setAttribute('aria-label','Відповідь, '+name.toLowerCase());
  input.oninput=()=>{const v=input.value.trim(),fine=nmt.clean('short',v);warn.textContent=v&&!fine&&!/^[-−–]$|[.,]$/.test(v)?'Запишіть число без одиниць: ціле або десятковий дріб.':'';onInput(fine)};
  card.append($('div',{className:'answer'},input),warn);
 }
 return card;
}
function reference(){
 const parts={
  'Алгебра':['a² − b² = (a − b)(a + b); (a ± b)² = a² ± 2ab + b²','ax² + bx + c = 0: D = b² − 4ac, x = (−b ± √D)/(2a)','aᵐ · aⁿ = aᵐ⁺ⁿ; aᵐ : aⁿ = aᵐ⁻ⁿ; (aᵐ)ⁿ = aᵐⁿ; a⁻ⁿ = 1/aⁿ','logₐ(bc) = logₐb + logₐc; logₐ(b/c) = logₐb − logₐc; logₐbⁿ = n · logₐb','Арифметична прогресія: aₙ = a₁ + d(n − 1), Sₙ = (a₁ + aₙ)n/2','Геометрична прогресія: bₙ = b₁qⁿ⁻¹, Sₙ = b₁(qⁿ − 1)/(q − 1)','Cₙᵏ = n!/(k!(n − k)!); P(A) = k/n'],
  'Тригонометрія й аналіз':['sin²α + cos²α = 1; tg α = sin α/cos α','sin 2α = 2sin α · cos α; cos 2α = cos²α − sin²α','sin 30° = 1/2; sin 45° = √2/2; sin 60° = √3/2; tg 45° = 1','(xⁿ)′ = nxⁿ⁻¹; (sin x)′ = cos x; (cos x)′ = −sin x; (eˣ)′ = eˣ; (ln x)′ = 1/x','Первісна для xⁿ: xⁿ⁺¹/(n + 1) + C, якщо n ≠ −1'],
  'Геометрія':['Трикутник: S = ah/2 = ab · sin γ/2; c² = a² + b² − 2ab · cos γ; a/sin α = 2R','Паралелограм: S = ah; ромб: S = d₁d₂/2; трапеція: S = (a + b)h/2','Коло: C = 2πr; круг: S = πr²','Призма: V = Sh; піраміда: V = Sh/3','Циліндр: V = πr²h, бічна поверхня 2πrh','Конус: V = πr²h/3, бічна поверхня πrl','Куля: V = 4πr³/3; сфера: S = 4πr²']
 };
 return $('details',{className:'card reference'},$('summary',{textContent:'Довідкові матеріали'}),...Object.entries(parts).flatMap(([name,list])=>[$('h3',{textContent:name}),$('ul',{},...list.map(v=>$('li',{textContent:v})))]));
}
// Similar tasks with an instant check. The teacher does not see them.
function practice(wrong,back){
 const own=wrong.map(t=>lib.similar(t.ref,t.text)).map((t,i)=>{
  const c=taskCard(t,i,'',()=>{});
  c.card.querySelector('.answer').append($('button',{type:'button',className:'main',textContent:'Перевірити',onclick:()=>c.setMark(c.input.value.trim()?checker.check(c.input.value,t.answer,t.text):'')}));
  c.input.onkeydown=e=>{if(e.key==='Enter')c.card.querySelector('.answer .main').click()};
  return c.card;
 });
 show($('p',{textContent:'Схожі задачі для тренування. Учитель їх не бачить.'}),...own,$('div',{className:'row'},$('button',{textContent:'Інші задачі',onclick:()=>practice(wrong,back)}),$('button',{className:'main',textContent:'Повернутися до роботи',onclick:()=>{back();scrollTo(0,0)}})));scrollTo(0,0);
}

/* ---------- Photos of the notebook ---------- */
const MAX_PHOTOS=6,PHOTO_SIZE=890000;
// A new JPEG is drawn from the photo, so the place and the time it was taken stay on the phone.
async function smallPhoto(file){
 const url=URL.createObjectURL(file),im=new Image(),c=document.createElement('canvas');
 try{
  im.src=url;await im.decode();
  let k=Math.min(1,2000/Math.max(im.naturalWidth,im.naturalHeight));
  for(let i=0;i<8;i++,k*=.8){
   c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
   const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
   const data=c.toDataURL('image/jpeg',.8);if(data.length<=PHOTO_SIZE)return data;
  }
  throw Error();
 }catch{throw Error('Не вдалося відкрити «'+file.name+'». Оберіть фото у форматі JPG або PNG.')}
 finally{c.width=c.height=1;URL.revokeObjectURL(url)}
}
function photoCard(ids,ask,handedIn){
 const list=$('div',{className:'photos'}),status=$('p',{className:'soft'}),pick=$('input',{type:'file',accept:'image/*',multiple:true,hidden:true}),add=$('button',{type:'button',onclick:()=>pick.click()});
 status.setAttribute('role','status');
 let tiles=[],queue=Promise.resolve();
 const paint=()=>{add.textContent=tiles.length?'Додати ще фото':'Додати фото';add.hidden=tiles.length>=MAX_PHOTOS;list.hidden=!tiles.length;tiles.forEach((t,i)=>{t.img.alt='Фото '+(i+1);t.drop.setAttribute('aria-label','Прибрати фото '+(i+1))})};
 const forget=t=>{tiles=tiles.filter(x=>x!==t);t.gone=true;t.element.remove();paint()};
 function tile(id){
  const t={id,img:$('img'),drop:$('button',{type:'button',className:'drop',textContent:'×'}),again:$('button',{type:'button',className:'again',textContent:'Надіслати ще раз',hidden:true})};
  t.element=$('figure',{},t.img,t.again,t.drop);
  t.again.onclick=()=>send(t);
  t.drop.onclick=async()=>{
   if(!t.id)return forget(t);
   t.drop.disabled=true;status.textContent='';
   try{await ask('photo-delete',{photo:t.id});forget(t)}catch(e){if(e.code===404)forget(t);else status.textContent=e.message}finally{t.drop.disabled=false}
  };
  tiles.push(t);list.append(t.element);paint();return t;
 }
 function send(t){
  t.again.hidden=true;t.failed=false;t.element.classList.add('busy');status.textContent='Надсилаємо фото…';
  queue=queue.then(async()=>{
   if(t.gone)return;
   try{
    const {photo}=await ask('photo-put',{data:t.img.src});t.id=photo;
    // Removed while it was on its way.
    if(t.gone)return ask('photo-delete',{photo}).catch(()=>{});
    status.textContent=handedIn()?'Фото додано. Натисніть «Здати ще раз», щоб учитель його перевірив.':'Фото додано. Учитель побачить його, коли ви здасте роботу.';
   }catch(e){t.failed=true;t.again.hidden=false;status.textContent=e.code===413?'Для цієї роботи більше фото додати не можна.':e.message}
   finally{t.element.classList.remove('busy')}
  });
 }
 pick.onchange=async()=>{
  const files=[...pick.files];pick.value='';status.textContent='';
  for(const file of files){
   if(tiles.length>=MAX_PHOTOS){status.textContent='Можна додати до '+MAX_PHOTOS+' фото.';break}
   try{const data=await smallPhoto(file);if(tiles.length<MAX_PHOTOS){const t=tile('');t.img.src=data;send(t)}}catch(e){status.textContent=e.message;break}
  }
 };
 for(const id of ids){const t=tile(id);ask('photo-read',{photo:id}).then(d=>{t.img.src=d.data},()=>{})}
 paint();
 return {card:$('section',{className:'card'},$('h2',{textContent:'Розв’язання із зошита'}),$('p',{className:'soft',textContent:'Сфотографуйте сторінки, щоб учитель побачив хід думок. Інші учні й батьки фото не бачать.'}),list,$('div',{className:'row'},add),pick,status),
  // True when everything that was chosen has reached the server.
  ready:async()=>{await queue;return !tiles.some(t=>t.failed)}};
}

/* ---------- Pupil ---------- */
function pupil(id){
 const memory='mb-homework:'+id;let me=null;
 try{me=JSON.parse(localStorage.getItem(memory))}catch{}
 const keep=()=>{try{localStorage.setItem(memory,JSON.stringify(me))}catch{}};
 const gone='Можливо, учитель видалив її або минув термін. Попросіть нове посилання.';
 async function start(){
  try{
   const d=await call('open',{id,...(me?.pupil?{pupil:me.pupil,token:me.token}:{})});
   heading.textContent=d.title;document.title=d.title+' · MathBoard';
   if(d.name)begin(d);else join(d);
  }catch(e){
   if(e.code===403&&me){me=null;try{localStorage.removeItem(memory)}catch{}return start()}
   if(e.code===404)return message('Роботу не знайдено',gone);
   message('Не вдалося відкрити роботу',e.message,$('button',{className:'main',textContent:'Спробувати ще раз',onclick:start}));
  }
 }
 const begin=d=>d.exam?exam(d):work(d);
 function join(d){
  const name=$('input',{maxLength:40,placeholder:'Наприклад, Оля К.',autocomplete:'off'}),status=$('p',{className:'soft'});status.setAttribute('role','status');name.setAttribute('aria-label','Ваше ім’я');
  const go=$('button',{className:'main',textContent:'Почати'});
  const form=$('form',{className:'card'},d.exam?$('p',{textContent:plural(d.count,'завдання','завдання','завдань')+' на '+d.minutes+' хвилин, як на НМТ. Час піде, щойно ви натиснете «Почати», і зупинити його не можна. Коли він вийде, робота здасться сама.'}):null,$('h2',{textContent:'Як вас звати?'}),$('p',{className:'soft',textContent:(d.exam?'':plural(d.tasks.length,'задача','задачі','задач')+'. ')+'Ім’я побачить лише вчитель. Можна вписати псевдонім, про який ви домовилися.'}),name,go,status);
  form.onsubmit=async e=>{e.preventDefault();if(!name.value.trim())return name.focus();go.disabled=true;status.textContent='';
   try{const joined=await call('join',{id,name:name.value});me={pupil:joined.pupil,token:joined.token};keep();begin(joined)}
   catch(x){status.textContent=x.code===409?'Таке ім’я вже є в цій роботі. Додайте першу літеру прізвища.':x.code===400?'Використайте літери, цифри, пробіл, крапку, апостроф чи дефіс.':x.message}
   finally{go.disabled=false}};
  show(form);name.focus();
 }
 /* ----- Mock НМТ: the server's clock, one attempt, points and the 100–200 scale ----- */
 function exam(d){
  if(d.submitted)return result(d);
  const answers=d.answers.slice(),end=Date.now()+d.left;let timer=0,clock=0,closed=false,sending=Promise.resolve();
  if(Array.isArray(me.draft)&&me.draft.length===answers.length)me.draft.forEach((v,i)=>{answers[i]=v});
  const status=$('span',{className:'soft'}),time=$('b',{className:'time'}),finish=$('button',{type:'button',className:'main',textContent:'Завершити'});status.setAttribute('role','status');time.setAttribute('role','timer');
  const jumps=d.tasks.map((t,i)=>{const b=$('button',{type:'button',textContent:i+1});b.onclick=()=>cards[i].scrollIntoView({block:'start',behavior:'smooth'});return b});
  const filled=i=>d.tasks[i].kind==='match'?/^[^-]{3}$/.test(answers[i]):!!answers[i];
  const paint=()=>jumps.forEach((b,i)=>{b.classList.toggle('done',filled(i));b.setAttribute('aria-label','Завдання '+(i+1)+(filled(i)?', є відповідь':', без відповіді'))});
  const save=()=>{clearTimeout(timer);const sent=answers.slice();
   sending=sending.then(()=>closed?null:call('save',{id,pupil:me.pupil,token:me.token,answers:sent})).then(()=>{if(!closed&&sent.every((v,i)=>v===answers[i])){delete me.draft;keep();status.textContent='Збережено'}},e=>{if(e.code===409)return reload();status.textContent=e.code===0?'Немає зв’язку. Відповіді є на цьому пристрої.':e.message})};
  const set=(i,v)=>{answers[i]=v;me.draft=answers.slice();keep();paint();status.textContent='';delete finish.dataset.sure;finish.textContent='Завершити';clearTimeout(timer);timer=setTimeout(save,1200)};
  const cards=d.tasks.map((t,i)=>examCard(t,i,answers[i],v=>set(i,v)));
  const stop=()=>{closed=true;clearTimeout(timer);clearInterval(clock);removeEventListener('online',online);document.removeEventListener('visibilitychange',hidden)};
  const reload=()=>{stop();delete me.draft;keep();start()};
  async function hand(auto){
   clearTimeout(timer);finish.disabled=true;status.textContent=auto?'Час вийшов. Надсилаємо роботу…':'Надсилаємо…';
   try{await sending;if(closed)return;const done=await call('submit',{id,pupil:me.pupil,token:me.token,answers});stop();delete me.draft;keep();result(done);scrollTo(0,0)}
   catch(e){status.textContent=e.code===404?'Цієї роботи вже немає.':auto?'Час вийшов, а зв’язку немає. Не закривайте сторінку: надішлемо, щойно він з’явиться.':e.message;if(auto&&e.code!==404&&!closed)timer=setTimeout(()=>hand(true),5000)}
   finally{finish.disabled=false}
  }
  finish.onclick=()=>{
   const empty=d.tasks.filter((_,i)=>!filled(i)).length;
   if(finish.dataset.sure!=='1'){finish.dataset.sure='1';finish.textContent='Так, здати';status.textContent=(empty?'Без повної відповіді: '+empty+'. ':'')+'Здати можна лише раз.';return}
   hand(false);
  };
  let over=false;
  const tick=()=>{
   const left=Math.max(0,Math.ceil((end-Date.now())/1000));time.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');time.classList.toggle('hurry',left<=300);
   if(!left&&!over){over=true;for(const el of document.querySelectorAll('main .card :is(input,button)'))el.disabled=true;hand(true)}
  };
  const online=()=>{if(me.draft&&!over)save()},hidden=()=>{if(document.hidden&&me.draft&&!over)save()};
  addEventListener('online',online);document.addEventListener('visibilitychange',hidden);
  show($('p',{className:'soft',textContent:d.name+', відповіді зберігаються самі.'}),reference(),...cards,$('div',{className:'bottom exam'},$('div',{},$('nav',{className:'jumps'},...jumps)),$('div',{},time,status,finish)));
  main.querySelector('.jumps').setAttribute('aria-label','Завдання');
  paint();clock=setInterval(tick,500);tick();if(me.draft&&!over)save();
 }
 function result(d){
  const got=d.points.reduce((n,p)=>n+p,0),mark=nmt.scaled(got),wrong=d.tasks.filter((t,i)=>d.points[i]<nmt.worth(t.kind)&&t.ref&&lib.similar(t.ref));
  show($('section',{className:'card prize'},$('p',{className:'score',textContent:mark??'Не складено'}),$('h2',{textContent:got+' з '+nmt.total+' балів'}),
   $('p',{className:'soft',textContent:(mark?'Це '+mark+' за шкалою 100–200, за таблицею НМТ '+nmt.year+' року.':'Щоб скласти НМТ, треба щонайменше 5 балів із 32.')+' Роботу здано, учитель її бачить.'}),
   wrong.length?$('button',{type:'button',className:'main',textContent:'Потренуватися на схожих',onclick:()=>practice(wrong,()=>result(d))}):null),
   ...d.tasks.map((t,i)=>{
    const card=examCard(t,i,d.sent[i]||'',null),max=nmt.worth(t.kind),p=d.points[i],kind=p===max?'ok':p?'wait':'bad';
    card.dataset.mark=kind;card.append($('p',{className:'badge '+kind,textContent:(p===max?'✓ Правильно':!d.sent[i]?'Без відповіді':p?'Частково правильно':'✗ Неправильно')+' · '+p+' з '+max}));return card;
   }));
 }
 function work(d){
  const answers=d.answers.slice();
  // Text typed without a connection is newer than the server's copy.
  if(Array.isArray(me.draft)&&me.draft.length===answers.length)me.draft.forEach((v,i)=>{answers[i]=v});
  const count=$('span'),status=$('p',{className:'soft'}),result=$('div',{hidden:true}),submit=$('button',{type:'button',className:'main'});status.setAttribute('role','status');
  let timer=0,sending=Promise.resolve();
  const paint=()=>{count.textContent='Виконано '+answers.filter(v=>v.trim()).length+' з '+answers.length;submit.textContent=d.tries?'Здати ще раз':'Здати'};
  const save=()=>{clearTimeout(timer);const sent=answers.slice();
   sending=sending.then(()=>call('save',{id,pupil:me.pupil,token:me.token,answers:sent})).then(()=>{if(sent.every((v,i)=>v===answers[i])){delete me.draft;keep();status.textContent='Збережено'}},e=>{status.textContent=e.code===0?'Немає зв’язку. Відповіді збережено на цьому пристрої.':e.message})};
  const cards=d.tasks.map((t,i)=>taskCard(t,i,answers[i],v=>{answers[i]=v;me.draft=answers.slice();keep();paint();status.textContent='';clearTimeout(timer);timer=setTimeout(save,1500)}));
  const photos=photoCard(d.photos||[],(action,data)=>action==='photo-put'?call(action,{pupil:me.pupil,token:me.token,...data},'/photo/'+id,90000):call(action,{id,pupil:me.pupil,token:me.token,...data}),()=>!!d.submitted);
  const marks=()=>cards.forEach((c,i)=>c.setMark(d.submitted&&d.sent[i]===answers[i].trim()?d.marks[i]:''));
  const prize=()=>{
   result.hidden=!d.submitted;if(!d.submitted)return;
   const right=d.marks.filter(m=>m===true).length,wait=d.marks.filter(m=>m===null).length,n=starsFor(right,d.tasks.length),wrong=d.tasks.filter((t,i)=>d.marks[i]!==true&&d.marks[i]!==null&&t.ref&&lib.similar(t.ref,t.text));
   const star=$('p',{className:'stars',textContent:stars(n)});star.setAttribute('role','img');star.setAttribute('aria-label','Зірок: '+n+' з 3');
   result.replaceChildren($('section',{className:'card prize'},n>1?$('p',{className:'sticker',textContent:sticker(d.title+d.name)}):null,star,$('h2',{textContent:'Правильно '+right+' з '+d.tasks.length}),
    $('p',{className:'soft',textContent:'Роботу здано, учитель її бачить.'+(wait?' '+plural(wait,'відповідь','відповіді','відповідей')+' перевірить учитель.':'')+(right<d.tasks.length-wait?' Можна виправити помилки й здати ще раз.':'')}),
    wrong.length?$('button',{type:'button',textContent:'Потренуватися на схожих',onclick:()=>practice(wrong,view)}):null));
  };
  submit.onclick=async()=>{
   const missing=answers.findIndex(v=>!v.trim());
   if(missing>=0&&submit.dataset.sure!=='1'){submit.dataset.sure='1';status.textContent='Задача '+(missing+1)+' без відповіді. Натисніть ще раз, щоб здати так.';cards[missing].input.focus();return}
   delete submit.dataset.sure;clearTimeout(timer);submit.disabled=true;status.textContent='Надсилаємо…';
   try{await sending;if(!await photos.ready()){status.textContent='Не всі фото надіслано. Надішліть їх ще раз або приберіть.';photos.card.scrollIntoView({block:'center',behavior:'smooth'});return}
    d=await call('submit',{id,pupil:me.pupil,token:me.token,answers});delete me.draft;keep();marks();prize();paint();status.textContent='Здано';result.scrollIntoView({block:'start',behavior:'smooth'})}
   catch(e){status.textContent=e.code===404?'Цієї роботи вже немає. '+gone:e.message}
   finally{submit.disabled=false}
  };
  const view=()=>show($('p',{className:'soft',textContent:d.name+', відповіді зберігаються самі.'}),result,...cards.map(c=>c.card),photos.card,$('div',{className:'bottom'},$('div',{},$('span',{},count,status),submit)));
  paint();marks();prize();view();
  if(me.draft)save();
  addEventListener('online',()=>{if(me.draft)save()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&me.draft)save()});
 }
 start();
}

/* ---------- Parents ---------- */
async function parents(token){
 heading.textContent='Прогрес з математики';document.title='Прогрес з математики · MathBoard';
 let d;try{d=await call('progress',{token})}catch(e){return message('Не вдалося відкрити прогрес',e.code===404?'Посилання вже не діє. Попросіть у вчителя нове.':e.message)}
 const topics=Object.entries(d.topics).sort((a,b)=>b[1][0]/b[1][1]-a[1][0]/a[1][1]),earned=d.works.reduce((n,w)=>n+starsFor(w.right,w.total),0);
 const weak=topics.filter(([,[r,t]])=>r/t<.6).map(([name])=>name);
 show($('section',{className:'card'},$('h2',{textContent:d.name}),$('p',{textContent:'Здано робіт: '+d.works.length+'. Зароблено зірок: '+earned+' ★'}),weak.length?$('p',{className:'soft',textContent:'Варто повторити: '+weak.slice(-3).reverse().join(', ')+'.'}):null),
  $('section',{className:'card'},$('h2',{textContent:'Теми'}),$('ul',{className:'works topics'},...topics.map(([name,[right,total]])=>{
   const p=Math.round(100*right/total),bar=$('i',{className:p>=80?'good':p>=50?'fair':'weak'});bar.style.setProperty('--part',p+'%');return $('li',{},$('span',{textContent:name}),bar,$('b',{textContent:right+' з '+total}));
  }))),
  $('section',{className:'card'},$('h2',{textContent:'Роботи'}),$('ul',{className:'works'},...d.works.map(w=>{const n=starsFor(w.right,w.total);
   return $('li',{},$('span',{},(n>1?sticker(w.title+d.name)+' ':'')+w.title,$('br'),$('span',{className:'soft',textContent:new Date(w.at).toLocaleDateString('uk-UA',{day:'numeric',month:'long'})+(w.wait?' · ще перевіряє вчитель: '+w.wait:'')})),$('b',{textContent:w.right+' з '+w.total+' '+(w.exam?'· '+(nmt.scaled(w.right)??'не складено'):stars(n))}))}))));
}
const hash=location.hash.slice(1),child=hash.match(/^batky=([a-f0-9]{64})$/);
addEventListener('hashchange',()=>location.reload());
if(child)parents(child[1]);
else if(/^[a-f0-9]{64}$/.test(hash))pupil(hash);
else message('Посилання неповне','Відкрийте посилання від учителя повністю.');
})();
