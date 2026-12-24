// The pupil's homework page and the parents' progress page. No account is needed:
// the link opens the work, and a private key in this browser continues it.
(()=>{'use strict';
const lib=window.mbTopicTasks,checker=window.mbTaskCheck,main=document.getElementById('main'),heading=document.getElementById('title');
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(c=>c!==null&&c!==undefined));return el};
const plural=(n,one,few,many)=>n+' '+(n%10===1&&n%100!==11?one:n%10>1&&n%10<5&&(n%100<10||n%100>20)?few:many);
async function call(action,data){
 let r;try{r=await fetch(window.MB_ROOMS_CONFIG.endpoint+'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,action:'homework-'+action}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})}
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
  const [kind,text]=m===true?['ok','✓ Правильно']:m===false?['bad','✗ Поки що неправильно. Спробуйте ще раз.']:m===null?['wait','Учитель перевірить цю відповідь']:['',''];
  card.dataset.mark=kind;badge.className='badge '+kind;badge.textContent=text;badge.hidden=!text;
 }
 return {card,input,setMark};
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
   if(d.name)work(d);else join(d);
  }catch(e){
   if(e.code===403&&me){me=null;try{localStorage.removeItem(memory)}catch{}return start()}
   if(e.code===404)return message('Роботу не знайдено',gone);
   message('Не вдалося відкрити роботу',e.message,$('button',{className:'main',textContent:'Спробувати ще раз',onclick:start}));
  }
 }
 function join(d){
  const name=$('input',{maxLength:40,placeholder:'Наприклад, Оля К.',autocomplete:'off'}),status=$('p',{className:'soft'});status.setAttribute('role','status');name.setAttribute('aria-label','Ваше ім’я');
  const go=$('button',{className:'main',textContent:'Почати'});
  const form=$('form',{className:'card'},$('h2',{textContent:'Як вас звати?'}),$('p',{className:'soft',textContent:plural(d.tasks.length,'задача','задачі','задач')+'. Ім’я побачить лише вчитель. Можна вписати псевдонім, про який ви домовилися.'}),name,go,status);
  form.onsubmit=async e=>{e.preventDefault();if(!name.value.trim())return name.focus();go.disabled=true;status.textContent='';
   try{const joined=await call('join',{id,name:name.value});me={pupil:joined.pupil,token:joined.token};keep();work(joined)}
   catch(x){status.textContent=x.code===409?'Таке ім’я вже є в цій роботі. Додайте першу літеру прізвища.':x.code===400?'Використайте літери, цифри, пробіл, крапку, апостроф чи дефіс.':x.message}
   finally{go.disabled=false}};
  show(form);name.focus();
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
  const marks=()=>cards.forEach((c,i)=>c.setMark(d.submitted&&d.sent[i]===answers[i].trim()?d.marks[i]:''));
  const prize=()=>{
   result.hidden=!d.submitted;if(!d.submitted)return;
   const right=d.marks.filter(m=>m===true).length,wait=d.marks.filter(m=>m===null).length,n=starsFor(right,d.tasks.length),wrong=d.tasks.filter((t,i)=>d.marks[i]!==true&&d.marks[i]!==null&&t.ref&&lib.similar(t.ref,t.text));
   const star=$('p',{className:'stars',textContent:stars(n)});star.setAttribute('role','img');star.setAttribute('aria-label','Зірок: '+n+' з 3');
   result.replaceChildren($('section',{className:'card prize'},n>1?$('p',{className:'sticker',textContent:sticker(d.title+d.name)}):null,star,$('h2',{textContent:'Правильно '+right+' з '+d.tasks.length}),
    $('p',{className:'soft',textContent:'Роботу здано, учитель її бачить.'+(wait?' '+plural(wait,'відповідь','відповіді','відповідей')+' перевірить учитель.':'')+(right<d.tasks.length-wait?' Можна виправити помилки й здати ще раз.':'')}),
    wrong.length?$('button',{type:'button',textContent:'Потренуватися на схожих',onclick:()=>practice(wrong)}):null));
  };
  submit.onclick=async()=>{
   const missing=answers.findIndex(v=>!v.trim());
   if(missing>=0&&submit.dataset.sure!=='1'){submit.dataset.sure='1';status.textContent='Задача '+(missing+1)+' без відповіді. Натисніть ще раз, щоб здати так.';cards[missing].input.focus();return}
   delete submit.dataset.sure;clearTimeout(timer);submit.disabled=true;status.textContent='Надсилаємо…';
   try{await sending;d=await call('submit',{id,pupil:me.pupil,token:me.token,answers});delete me.draft;keep();marks();prize();paint();status.textContent='Здано';result.scrollIntoView({block:'start',behavior:'smooth'})}
   catch(e){status.textContent=e.code===404?'Цієї роботи вже немає. '+gone:e.message}
   finally{submit.disabled=false}
  };
  const practice=wrong=>{
   const list=wrong.map(t=>lib.similar(t.ref,t.text)),own=list.map((t,i)=>{
    const c=taskCard(t,i,'',()=>{});
    c.card.querySelector('.answer').append($('button',{type:'button',className:'main',textContent:'Перевірити',onclick:()=>c.setMark(c.input.value.trim()?checker.check(c.input.value,t.answer,t.text):'')}));
    c.input.onkeydown=e=>{if(e.key==='Enter')c.card.querySelector('.answer .main').click()};
    return c.card;
   });
   show($('p',{textContent:'Схожі задачі для тренування. Учитель їх не бачить.'}),...own,$('div',{className:'row'},$('button',{textContent:'Інші задачі',onclick:()=>practice(wrong)}),$('button',{className:'main',textContent:'Повернутися до роботи',onclick:()=>view()})));scrollTo(0,0);
  };
  const view=()=>show($('p',{className:'soft',textContent:d.name+', відповіді зберігаються самі.'}),result,...cards.map(c=>c.card),$('div',{className:'bottom'},$('div',{},$('span',{},count,status),submit)));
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
   return $('li',{},$('span',{},(n>1?sticker(w.title+d.name)+' ':'')+w.title,$('br'),$('span',{className:'soft',textContent:new Date(w.at).toLocaleDateString('uk-UA',{day:'numeric',month:'long'})+(w.wait?' · ще перевіряє вчитель: '+w.wait:'')})),$('b',{textContent:w.right+' з '+w.total+' '+stars(n)}))}))));
}
const hash=location.hash.slice(1),child=hash.match(/^batky=([a-f0-9]{64})$/);
addEventListener('hashchange',()=>location.reload());
if(child)parents(child[1]);
else if(/^[a-f0-9]{64}$/.test(hash))pupil(hash);
else message('Посилання неповне','Відкрийте посилання від учителя повністю.');
})();
