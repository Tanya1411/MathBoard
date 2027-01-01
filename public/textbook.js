/* Textbooks of the teacher: a PDF or DjVu is kept in this browser and on the teacher's own Google Drive, opens on every
   device at the page where the teacher stopped, and one exercise is cut out of it and put on the board. */
(function(){
'use strict';
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children);return el};
const LAST='mathboard-textbook-last', PAGE_WIDTH=1000, SHARP=2, MAX_AREA=12e6;

/* ---------- The shelf: a description of each book apart from its file, so that turning a page rewrites only a line ---------- */
let base=null;
function database(){
 return base||=new Promise((resolve,reject)=>{
  const r=indexedDB.open('mathboard-textbooks',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('books',{keyPath:'id'});r.result.createObjectStore('files')};
  r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();base=null};resolve(r.result)};
  r.onerror=r.onblocked=()=>{base=null;reject(Error('Цей браузер не дозволяє зберігати підручники. Можливо, відкрито приватне вікно.'))};
 });
}
async function shelf(mode,work){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['books','files'],mode),r=work(t.objectStore('books'),t.objectStore('files'));
  t.oncomplete=()=>resolve(r?.result);
  t.onerror=t.onabort=()=>reject(t.error?.name==='QuotaExceededError'?Error('У браузері бракує місця для цього файла. Приберіть непотрібний підручник або звільніть місце на пристрої.'):Error('Не вдалося зберегти підручник у цьому браузері.'));
 });
}
const all=async()=>(await shelf('readonly',books=>books.getAll())).sort((a,b)=>a.name.localeCompare(b.name,'uk'));
const fileOf=id=>shelf('readonly',(_,files)=>files.get(id));
const record=id=>shelf('readonly',books=>books.get(id));
// Only the named fields change, so a turned page and a finished upload never undo each other, and a removed book does not return.
const patch=(id,fields)=>shelf('readwrite',books=>{books.get(id).onsuccess=e=>{if(e.target.result)books.put({...e.target.result,...fields})}});
const drop=id=>shelf('readwrite',(list,files)=>{list.delete(id);files.delete(id)});

/* ---------- Numbers: `shift` is how many pages of the file come before the page with number 1 ---------- */
const printed=(book,n)=>n-(book.shift||0);
const label=(book,n)=>printed(book,n)>0?String(printed(book,n)):'';
function wanted(book,text,total){
 const n=/^\s*\d{1,5}\s*$/.test(text)?Number(text)+(book.shift||0):NaN;
 return n>=1&&n<=total?n:0;
}

/* ---------- Window ---------- */
let dialog=null,ui=null,books=[],book=null,task=null,doc=null,turn=0,render=null,box=null,busy=false,saving=0;
const status=(text,bad=false)=>{ui.status.textContent=text;ui.status.classList.toggle('bad',bad)};
function build(){
 document.head.append($('style',{textContent:`
#mb-textbook{width:min(860px,calc(100vw - 16px));max-width:none;height:min(1000px,calc(100dvh - 16px));max-height:none;box-sizing:border-box;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif;overflow:hidden}
#mb-textbook[open]{display:flex;flex-direction:column;gap:8px}
#mb-textbook::backdrop{background:#0006}
#mb-textbook [hidden]{display:none!important}
#mb-textbook :is(header,nav,footer,form){display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0}
#mb-textbook header{flex-wrap:nowrap}
#mb-textbook h2{margin:0;font-size:18px;flex:1;min-width:0}
#mb-textbook :is(button,select,input){box-sizing:border-box;min-height:40px;padding:6px 12px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:inherit;font:600 14px/1.2 system-ui,sans-serif}
#mb-textbook button{cursor:pointer}
#mb-textbook button:disabled{opacity:.5;cursor:default}
#mb-textbook button.main{background:var(--accent);border-color:var(--accent);color:var(--panel)}
#mb-textbook select{flex:1;min-width:0;max-width:100%}
#mb-textbook input{width:76px;font-size:16px;text-align:center}
#mb-textbook .mbtb-close{width:40px;padding:0;border:0;background:none;font-size:24px}
#mb-textbook nav{justify-content:center}
#mb-textbook .mbtb-turn{width:44px;padding:0;font-size:22px}
#mb-textbook label{display:inline-flex;align-items:center;gap:8px}
#mb-textbook .mbtb-view{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;border:1px solid var(--line);border-radius:10px;background:#64748b2e}
#mb-textbook .mbtb-page{position:relative;margin:0 auto;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none}
#mb-textbook canvas{display:block;width:100%;height:100%;background:#fff}
#mb-textbook .mbtb-box{position:absolute;border:2px solid #1d4ed8;background:#1d4ed81f;pointer-events:none}
#mb-textbook :is(.mbtb-empty,.mbtb-far){display:grid;place-content:center;justify-items:center;gap:12px;height:100%;padding:16px;text-align:center}
#mb-textbook :is(.mbtb-empty,.mbtb-far) p{margin:0;max-width:420px}
#mb-textbook footer{justify-content:space-between}
#mb-textbook footer p{flex:1 1 200px;margin:0;font-size:13px;color:var(--muted)}
#mb-textbook footer p.bad,#mb-textbook .mbtb-cloud.bad{color:#dc2626}
#mb-textbook .mbtb-cloud{display:flex;align-items:center;gap:8px;margin:0;font-size:12px;color:var(--muted)}
#mb-textbook .mbtb-cloud button{flex:none;min-height:32px;padding:4px 10px;font-size:12px;color:var(--ink)}
#mb-textbook :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
@media(max-width:560px){#mb-textbook{padding:8px}#mb-textbook header.mbtb-filled h2,#mb-textbook label>.mbtb-word{display:none}#mb-textbook nav,#mb-textbook nav form{gap:6px;flex-wrap:nowrap}#mb-textbook nav input{width:62px;padding:6px}#mb-textbook [data-short]{font-size:0;min-width:44px;padding:0;flex:none}#mb-textbook [data-short]::after{content:attr(data-short);font-size:18px}#mb-textbook footer>button{flex:1}#mb-textbook footer p{flex-basis:100%}}`}));
 const button=(text,onclick,props={})=>$('button',{type:'button',textContent:text,onclick,...props});
 ui={
  list:$('select',{onchange:()=>show(books.find(b=>b.id===ui.list.value))}),
  number:$('input',{type:'text',inputMode:'numeric',autocomplete:'off',maxLength:5}),
  total:$('span'),prev:button('‹',()=>go(book.page-1),{className:'mbtb-turn',title:'Попередня сторінка'}),
  next:button('›',()=>go(book.page+1),{className:'mbtb-turn',title:'Наступна сторінка'}),
  shift:button('Номер не збігається?',()=>{ui.fix.hidden=!ui.fix.hidden;if(!ui.fix.hidden){ui.real.value='';ui.real.focus()}}),
  real:$('input',{type:'text',inputMode:'numeric',autocomplete:'off',maxLength:5}),
  view:$('div',{className:'mbtb-view'}),page:$('div',{className:'mbtb-page'}),canvas:$('canvas'),box:$('div',{className:'mbtb-box',hidden:true}),
  file:$('input',{type:'file',accept:'.pdf,.djvu,.djv,application/pdf',hidden:true}),
  remove:button('Прибрати',remove,{title:'Прибрати цей підручник'}),
  add:button('+ Підручник',()=>ui.file.click()),
  status:$('p'),whole:button('Уся сторінка',putPage,{title:'Додати цю сторінку підручника новою сторінкою дошки'}),
  cut:button('Вирізане на дошку',putCut,{className:'main'})
 };
 for(const [b,short] of [[ui.shift,'№'],[ui.remove,'🗑'],[ui.add,'+']])b.dataset.short=short;
 ui.number.setAttribute('aria-label','Номер сторінки');ui.list.setAttribute('aria-label','Підручник');ui.status.setAttribute('role','status');ui.canvas.setAttribute('aria-label','Сторінка підручника');
 for(const b of [ui.prev,ui.next,ui.remove,ui.whole])b.setAttribute('aria-label',b.title);
 ui.page.append(ui.canvas,ui.box);
 ui.empty=$('div',{className:'mbtb-empty'},$('p',{textContent:'Додайте підручник у PDF або DjVu. Він відкриватиметься на тій сторінці, де ви зупинилися. Якщо ви ввійшли через Google, файл збережеться й на вашому Google Диску та буде на всіх ваших пристроях. Учні його не бачать, лише те, що ви поставите на дошку.'}),button('Вибрати файл',()=>ui.file.click(),{className:'main'}));
 ui.far=$('div',{className:'mbtb-far',hidden:true},ui.farText=$('p'),ui.bring=button('',()=>bring(book),{className:'main'}));
 ui.view.append(ui.page,ui.empty,ui.far);
 ui.cloud=$('p',{className:'mbtb-cloud',hidden:true},ui.cloudText=$('span'),ui.cloudDo=button('',()=>ui.cloudDo.run()));
 ui.nav=$('nav',{},ui.prev,$('form',{noValidate:true,onsubmit:e=>{e.preventDefault();jump()}},$('label',{},$('span',{className:'mbtb-word',textContent:'Сторінка'}),ui.number),ui.total,button('Перейти',jump)),ui.next,ui.shift);
 ui.fix=$('form',{hidden:true,noValidate:true,onsubmit:e=>{e.preventDefault();align()}},$('label',{},'Який номер надруковано на цій сторінці?',ui.real),button('Зберегти',align));
 ui.foot=$('footer',{},ui.status,ui.whole,ui.cut);
 dialog=$('dialog',{id:'mb-textbook'},ui.head=$('header',{},$('h2',{textContent:'Підручник'}),ui.list,ui.remove,ui.add,button('×',()=>dialog.close(),{className:'mbtb-close',ariaLabel:'Закрити'})),ui.nav,ui.fix,ui.view,ui.foot,ui.cloud,ui.file);
 dialog.setAttribute('aria-label','Підручник');
 ui.file.onchange=()=>{const f=ui.file.files[0];ui.file.value='';if(f)add(f)};
 dialog.addEventListener('close',()=>{flush();tell();release()});
 // Keys and pasted text in this window do not reach the board.
 for(const type of ['keyup','paste','copy','cut'])dialog.addEventListener(type,e=>e.stopPropagation());
 dialog.addEventListener('keydown',e=>{
  e.stopPropagation();
  if(!doc||busy||e.target.matches('input,select')||e.ctrlKey||e.metaKey||e.altKey)return;
  const by={ArrowLeft:-1,PageUp:-1,ArrowRight:1,PageDown:1}[e.key];
  if(by){e.preventDefault();go(book.page+by)}
 });
 selecting();
 let wait;new ResizeObserver(()=>{clearTimeout(wait);wait=setTimeout(()=>{if(dialog.open&&doc&&!busy&&Math.abs(width()-ui.page.clientWidth)>1)paint()},150)}).observe(ui.view);
 document.body.append(dialog);
}
function sync(){
 const ready=!!doc&&!busy,shown=books.length&&!book?.away;
 ui.list.replaceChildren(...books.map(b=>$('option',{value:b.id,textContent:(b.away?'☁ ':'')+b.name,selected:b.id===book?.id})));
 ui.head.classList.toggle('mbtb-filled',!!books.length);
 ui.list.hidden=ui.remove.hidden=!books.length;ui.empty.hidden=!!books.length;
 ui.nav.hidden=ui.foot.hidden=ui.page.hidden=!shown;ui.add.hidden=!books.length;
 ui.list.disabled=ui.remove.disabled=ui.add.disabled=busy;
 if(!doc)ui.fix.hidden=true;
 ui.number.disabled=ui.shift.disabled=ui.whole.disabled=!ready;
 ui.prev.disabled=!ready||book.page<=1;ui.next.disabled=!ready||book.page>=doc.numPages;
 ui.cut.disabled=!ready||!box;
 if(doc){ui.number.value=label(book,book.page);ui.number.placeholder='—';ui.total.textContent='із '+Math.max(1,printed(book,doc.numPages))}
 paintCloud();
}
const hint=()=>status(label(book,book.page)?'Обведіть вправу, щоб поставити на дошку лише її.':'На цій сторінці немає номера. Обведіть вправу, щоб поставити на дошку лише її.');
function release(){turn++;render?.cancel();render=null;task?.destroy?.().catch(()=>{});task=doc=null;box=null;busy=false}
const reader=()=>window.mb54Import;

async function open(){
 if(window.mbPupil||document.querySelector('dialog[open]')||document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom'))return;
 if(!dialog)build();
 books=[];book=null;box=null;sync();dialog.showModal();
 try{
  await flush();books=await all();if(!dialog.open)return;
  void meet();
  const first=latest();if(first)await show(first);else sync();
 }catch(e){fail(e)}
}
function latest(){
 let last='';try{last=localStorage.getItem(LAST)}catch{}
 return books.find(b=>b.id===last)||books.slice().sort((a,b)=>(b.at||0)-(a.at||0))[0];
}
function fail(e){if(dialog.open){ui.foot.hidden=false;status(reader().pdfError(e),true)}}
async function show(next){
 release();const mine=turn;book=next;clear();sync();status('Відкриваємо підручник…');
 try{localStorage.setItem(LAST,book.id)}catch{}
 if(book.away)return;
 try{
  const file=await fileOf(book.id);if(mine!==turn)return;
  if(!file&&book.drive?.id&&book.size){book.away=true;sync();return}
  if(!file)throw Error('Файла цього підручника вже немає в браузері. Приберіть його й додайте знову.');
  const opened=await reader().openBook(file);
  opened.promise.catch(()=>{});if(mine!==turn){opened.destroy?.().catch(()=>{});return}
  task=opened;opened.broken?.catch(e=>{if(task===opened){release();clear();sync();fail(e)}});
  const ready=await task.promise;if(mine!==turn)return;
  doc=ready;book.page=Math.min(Math.max(1,book.page||1),doc.numPages);
  await paint();
 }catch(e){if(mine===turn){sync();fail(e)}}
}
async function add(file){
 if(busy)return;
 release();const mine=turn;busy=true;sync();ui.foot.hidden=false;status('Перевіряємо файл…');
 let opened;
 try{
  file=await reader().detectFile(file);
  if(!['pdf','djvu'].includes(reader().fileKind(file)))throw Error('Виберіть підручник у форматі PDF або DjVu.');
  opened=await reader().openBook(file);await Promise.race([opened.promise.then(d=>d.getPage(1)),opened.broken||new Promise(()=>{})]);
  const known=await sameBook(file);
  if(mine!==turn)return;
  status('Зберігаємо підручник у браузері…');
  const made=known||{id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),name:title(file.name),page:1,shift:0,at:Date.now(),size:file.size};
  if(!known||known.away)await shelve(made,file);
  await flush();
  // Ask the browser not to clear the books when the device runs low on space.
  navigator.storage?.persist?.().catch(()=>{});
  const kept=await all();books=[...kept,...books.filter(b=>b.away&&!kept.some(k=>k.id===b.id))];if(mine!==turn)return;
  busy=false;await show(books.find(b=>b.id===made.id));void send();
 }catch(e){
  if(mine!==turn)return;
  busy=false;const back=book;
  if(back){await show(back);if(book===back)fail(e)}else{sync();fail(e)}
 }finally{opened?.destroy?.().catch(()=>{})}
}
async function remove(){
 const gone=book;
 if(!gone||busy)return;
 const everywhere=linked(gone)&&ready();
 if(!await window.mbDialogs.confirm('Прибрати «'+gone.name+'»'+(everywhere?' з усіх ваших пристроїв? Файл потрапить у кошик вашого Google Диска, звідки його можна повернути протягом 30 днів.':gone.drive?.id?' лише з цього пристрою? На Google Диску файл залишиться.':' із цього браузера?')+' Те, що вже стоїть на дошці, залишиться.')||!dialog.open)return;
 try{
  if(everywhere){await drive().trash(gone.drive.id);there=there.filter(f=>f.id!==gone.drive.id)}
  if(unsaved?.id===gone.id)unsaved=null;untold.delete(gone.id);await drop(gone.id);
  await forget(gone);
 }catch(e){fail(e)}
}
async function forget(gone){
 books=books.filter(b=>b.id!==gone.id);
 if(book?.id!==gone.id){sync();return}
 release();clear();book=null;
 if(books[0]&&dialog.open)await show(books[0]);else sync();
}

/* ---------- The same shelf on the teacher's Google Drive ----------
   `drive` of a book: {account,id}; an empty id means that the file was deleted there and is not sent again by itself.
   `away`: the book is on the Drive but not yet on this device; such a book is never written to this browser. */
let who='',there=[],meeting=0,checking=false,missed='',sending=null,waiting=null;
const jobs=new Map(),failed=new Map(),untold=new Map();
const drive=()=>window.mbTextbookDrive,ready=()=>!!drive()?.ready(),linked=b=>!!b?.drive?.id&&b.drive.account===who;
const title=name=>name.replace(/\.[^.]+$/,'').trim().slice(0,120)||'Підручник';
const shelve=({away,...made},file)=>shelf('readwrite',(list,files)=>{list.put(made);files.put(file,made.id)});
const hash=async file=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
const why=e=>/storageQuota/.test(e?.message)?'на Диску бракує місця.':navigator.onLine===false||/мережі|вчасно/.test(e?.message)?'немає стабільного зв’язку.':e?.message||'спробуйте ще раз.';
const place=b=>({page:String(b.page||1),shift:String(b.shift||0),at:String(b.at||0)});
function fromDrive(f){
 const n=(k,d)=>Number.isSafeInteger(Number(f.appProperties?.[k]??NaN))?Number(f.appProperties[k]):d;
 return {name:title(f.name),page:Math.max(1,n('page',1)),shift:n('shift',0),at:n('at',0),size:Number(f.size)||0,sha:f.sha256Checksum||'',type:f.mimeType,drive:{account:who,id:f.id}};
}
// Choosing the same file again opens the book that is already here instead of a second one.
async function sameBook(file){
 let mark='';
 for(const b of books){
  const own=b.away?null:await fileOf(b.id);
  if((own?own.size:b.size)!==file.size)continue;
  try{mark||=await hash(file);if((own?await hash(own):b.sha)===mark)return b}catch{return null}
 }
 return null;
}
// Compares the two shelves: the later place in a book wins, and books of other devices join the list.
async function meet(){
 const mine=++meeting,here=()=>mine===meeting&&dialog.open;
 missed='';failed.clear();checking=true;paintCloud();
 try{
  if(!ready()&&window.mbUnifiedAccount?.active())await window.mbUnifiedAccount.renew();
  if(!here()||!ready())return;
  const account=await drive().account(),list=await drive().list();if(!here())return;
  who=account;there=list;
  for(const b of books.filter(b=>linked(b)&&!b.away)){
   const f=there.find(f=>f.id===b.drive.id);
   if(!f){
    const state=await drive().state(b.drive.id);if(!here())return;
    if(state==='removed'){await drop(b.id);if(!here())return;await forget(b)}
    else if(state==='gone')await link(b,{account,id:''});
    continue;
   }
   await follow(b,fromDrive(f));if(!here())return;
  }
  for(const f of there)if(!books.some(b=>b.drive?.id===f.id))books.push({...fromDrive(f),id:'drive-'+f.id,away:true});
  books.sort((a,b)=>a.name.localeCompare(b.name,'uk'));
  checking=false;
  if(!book&&books.length&&!busy)await show(latest());else sync();
  void send();
 }catch(e){if(here())missed=why(e)}
 finally{if(mine===meeting){checking=false;paintCloud()}}
}
async function link(b,to,more={}){Object.assign(b,{drive:to,...more});await patch(b.id,{drive:to,...more})}
async function follow(b,far){
 const fields={name:far.name};
 if(far.at>(b.at||0))Object.assign(fields,{page:far.page,shift:far.shift,at:far.at});
 else if((b.at||0)>far.at){untold.set(b.id,b);tell()}
 const moved=fields.at&&b===book&&doc&&!busy;
 Object.assign(b,fields);await patch(b.id,fields);
 if(moved&&b===book&&doc){b.page=Math.min(b.page,doc.numPages);clear();paint()}
}
// The place in the book goes to the Drive a little after the last turned page and when the window closes.
let telling=0;
function tell(){
 clearTimeout(telling);if(!ready())return;
 for(const [id,b] of untold){
  const file=(books.find(x=>x.id===id)||b).drive;
  if(linked({drive:file})){untold.delete(id);drive().note(file.id,place(b)).catch(()=>{})}
 }
}
// Books go to the Drive one by one. A call needs the whole connection, so they wait for its end.
function send(){
 clearTimeout(waiting);
 return sending||=(async()=>{
  for(let b;ready()&&who&&(b=books.find(b=>!b.away&&!b.drive&&!failed.has(b.id)));){
   if(window.mbLivekitPanel?.callAudio?.().inCall){waiting=setTimeout(send,30000);break}
   jobs.set(b.id,0);paintCloud();
   try{await sendBook(b)}catch(e){failed.set(b.id,why(e))}
   finally{jobs.delete(b.id);paintCloud()}
  }
 })().finally(()=>{sending=null;paintCloud()});
}
async function sendBook(b){
 const account=who,work=async()=>{
  const now=await record(b.id),file=now&&await fileOf(b.id);
  if(!file){failed.set(b.id,'файла немає в цьому браузері.');return}
  if(now.drive){b.drive=now.drive;return} // another tab has done it
  // The same file may have come from another device before.
  const alike=there.filter(f=>Number(f.size)===file.size&&f.sha256Checksum&&!books.some(x=>!x.away&&x.drive?.id===f.id));
  const mark=alike.length?await hash(file).catch(()=>''):'',twin=alike.find(f=>f.sha256Checksum===mark);
  const type=reader().fileKind(file)==='djvu'?'image/vnd.djvu':'application/pdf';
  const id=twin?.id||await drive().save(file.type===type?file:new File([file],file.name,{type}),b.name+(type==='application/pdf'?'.pdf':'.djvu'),place(b),part=>{jobs.set(b.id,part);paintCloud()});
  if(!await record(b.id)){if(!twin)await drive().trash(id);return} // removed on the way
  await link(b,{account,id},{size:file.size,type});
  // The list may have been read anew while the file was on its way.
  const live=books.find(x=>x.id===b.id);if(live&&live!==b)Object.assign(live,{drive:b.drive,size:b.size,type});
  if(twin){books=books.filter(x=>!x.away||x.drive.id!==id);if(live)await follow(live,fromDrive(twin));sync()}
  else tell();
 };
 await (navigator.locks?.request?navigator.locks.request('mathboard-textbook-'+b.id,work):work());
}
async function bring(b){
 if(!b?.away||jobs.has(b.id)||!ready())return paintCloud();
 jobs.set(b.id,0);failed.delete(b.id);paintCloud();
 try{
  const raw=await drive().read(b.drive.id,b.size,part=>{jobs.set(b.id,part);paintCloud()});
  const live=books.find(x=>x.id===b.id);if(!live)return;
  await shelve(live,new File([raw],live.name+(live.type==='application/pdf'?'.pdf':'.djvu'),{type:live.type}));
  delete live.away;navigator.storage?.persist?.().catch(()=>{});
  if(dialog.open&&book?.id===live.id)await show(live);
 }catch(e){failed.set(b.id,why(e))}
 finally{jobs.delete(b.id);if(dialog.open)sync()}
}
function paintCloud(){
 const b=book,part=jobs.get(b?.id),percent=Math.min(99,Math.floor((part||0)*100))+'%',bad=failed.get(b?.id);
 ui.far.hidden=!b?.away;
 if(b?.away){
  ui.farText.textContent=bad?'Не вдалося завантажити: '+bad:'«'+b.name+'» є на вашому Google Диску. Завантажте його на цей пристрій один раз, далі він відкриватиметься одразу.';
  ui.bring.disabled=part!==undefined;
  ui.bring.textContent=part!==undefined?'Завантажуємо… '+percent:'Завантажити ('+Math.max(1,Math.round(b.size/1048576))+' МБ)';
 }
 const again=()=>{failed.delete(b?.id);void send()};
 const [text,label='',run=null,wrong=false]=
  !ready()?checking?['Перевіряємо ваш Google Диск…']:!window.mbUnifiedAccount||navigator.onLine===false?['']:
   ['Увійдіть через Google, щоб підручники були на всіх ваших пристроях.','Увійти',()=>{dialog.close();window.mbUnifiedAccount.open()}]:
  part!==undefined&&!b.away?['Зберігаємо на ваш Google Диск: '+percent+'. Не закривайте вкладку з дошкою.']:
  checking&&!linked(b)?['Перевіряємо ваш Google Диск…']:
  missed?['Google Диск недоступний: '+missed,'Ще раз',meet,true]:
  !b||b.away?['']:
  bad?['Не збережено на Google Диск: '+bad,'Ще раз',again,true]:
  linked(b)?['☁ Є на вашому Google Диску, відкриється на всіх ваших пристроях.']:
  b.drive?.id?['Збережено на Google Диску іншого вашого акаунта.']:
  b.drive?['Файл видалено з Google Диска, він є лише на цьому пристрої.','Зберегти знову',async()=>{await link(b,undefined);again()}]:
  [window.mbLivekitPanel?.callAudio?.().inCall?'Збережемо на ваш Google Диск, коли закінчиться відеозв’язок.':'Чекає на збереження на ваш Google Диск.'];
 ui.cloud.hidden=!text;ui.cloudText.textContent=text;ui.cloud.classList.toggle('bad',wrong);
 ui.cloudDo.hidden=!label;ui.cloudDo.textContent=label;ui.cloudDo.run=run;
}

/* ---------- Pages ---------- */
let unsaved=null;
function flush(){clearTimeout(saving);const now=unsaved;unsaved=null;return now?patch(now.id,{page:now.page,shift:now.shift,at:now.at}).catch(()=>{}):null}
function remember(){
 book.at=Date.now();unsaved={...book};clearTimeout(saving);saving=setTimeout(flush,250);
 untold.set(book.id,book);clearTimeout(telling);telling=setTimeout(tell,4000);
}
function go(n){if(!doc||busy||n<1||n>doc.numPages||n===book.page)return;book.page=n;clear();ui.fix.hidden=true;ui.view.scrollTop=0;remember();paint()}
function jump(){
 if(!doc)return;
 const n=wanted(book,ui.number.value,doc.numPages);
 if(!n){status('Такої сторінки немає. Остання має номер '+Math.max(1,printed(book,doc.numPages))+'.',true);ui.number.select();return}
 if(n===book.page){sync();hint()}else go(n);
 ui.number.blur();
}
function align(){
 if(!doc)return;
 if(!/^\s*\d{1,5}\s*$/.test(ui.real.value)||!Number(ui.real.value)){status('Впишіть номер, який бачите на сторінці.',true);ui.real.focus();return}
 book.shift=book.page-Number(ui.real.value);remember();ui.fix.hidden=true;sync();status('Готово, номери тепер збігаються з надрукованими.');
}
// A finger draws the frame instead of scrolling, so on a touch screen the whole page is in sight.
let shape=1;
function width(){
 const w=ui.view.clientWidth,h=ui.view.clientHeight;
 return Math.floor(matchMedia('(pointer:coarse)').matches?Math.min(w,h*shape):w);
}
async function draw(scale){
 const page=await doc.getPage(book.page),view=page.getViewport({scale}),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(view.width));canvas.height=Math.max(1,Math.round(view.height));
 const job=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport:view,background:'white'});
 render=job;
 try{await job.promise;return canvas}finally{if(render===job)render=null;page.cleanup?.()}
}
const areaScale=(size,w)=>Math.min(w/size.width,Math.sqrt(MAX_AREA/(size.width*size.height)));
async function paint(){
 const mine=++turn;render?.cancel();sync();
 try{
  const page=await doc.getPage(book.page);if(mine!==turn)return;
  const size=page.getViewport({scale:1});shape=size.width/size.height;
  const w=width();ui.page.style.width=w+'px';ui.page.style.height=w/shape+'px';
  const made=await draw(areaScale(size,w*Math.min(2,window.devicePixelRatio||1)));
  if(mine!==turn)return;
  ui.canvas.width=made.width;ui.canvas.height=made.height;ui.canvas.getContext('2d').drawImage(made,0,0);made.width=made.height=1;
  if(!box)hint();
 }catch(e){if(mine===turn)fail(e)}
}

/* ---------- Frame around an exercise, in parts of the page ---------- */
function clear(){box=null;ui.box.hidden=true;ui.cut.disabled=true}
function selecting(){
 let from=null,id=null;
 const at=e=>{const r=ui.page.getBoundingClientRect();return {x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}};
 const stretch=p=>{
  box={x:Math.min(from.x,p.x),y:Math.min(from.y,p.y),w:Math.abs(p.x-from.x),h:Math.abs(p.y-from.y)};
  Object.assign(ui.box.style,{left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'});ui.box.hidden=false;
 };
 ui.page.addEventListener('pointerdown',e=>{if(!doc||busy||e.button||id!==null)return;e.preventDefault();document.activeElement?.blur?.();id=e.pointerId;from=at(e);clear();try{ui.page.setPointerCapture(id)}catch{}});
 ui.page.addEventListener('pointermove',e=>{if(e.pointerId===id)stretch(at(e))});
 const end=e=>{
  if(e.pointerId!==id)return;id=null;
  const r=ui.page.getBoundingClientRect();
  if(!box||e.type==='pointercancel'||box.w*r.width<12||box.h*r.height<12){clear();if(doc)hint()}
  else{ui.cut.disabled=busy;status('Вирізане стане на поточну сторінку дошки.')}
 };
 ui.page.addEventListener('pointerup',end);ui.page.addEventListener('pointercancel',end);
}

/* ---------- To the board ---------- */
async function put(work){
 if(!doc||busy)return;
 busy=true;sync();const mine=turn;
 try{await work(()=>mine===turn&&dialog.open)}
 catch(e){if(mine===turn)fail(e)}
 finally{if(mine===turn){busy=false;sync()}}
}
const putCut=()=>box&&put(async here=>{
 status('Готуємо вирізане…');
 const part=box,size=(await doc.getPage(book.page)).getViewport({scale:1});
 const page=await draw(areaScale(size,PAGE_WIDTH*SHARP));if(!here())return;
 const cut=document.createElement('canvas');
 cut.width=Math.max(1,Math.round(part.w*page.width));cut.height=Math.max(1,Math.round(part.h*page.height));
 cut.getContext('2d').drawImage(page,Math.round(part.x*page.width),Math.round(part.y*page.height),cut.width,cut.height,0,0,cut.width,cut.height);
 page.width=page.height=1;
 const blob=await new Promise(done=>cut.toBlob(done,'image/jpeg',.92));cut.width=cut.height=1;
 if(!here())return;
 if(!blob)throw Error('Не вдалося вирізати цю частину. Спробуйте ще раз.');
 dialog.close();
 await window.mb54Board.addPicture(new File([blob],'textbook.jpg',{type:'image/jpeg'}),part.w*PAGE_WIDTH);
});
const putPage=()=>put(async here=>{
 status('Готуємо сторінку…');
 if(!window.mb54Board.remainingPages())throw Error('На дошці вже найбільша кількість сторінок. Виріжте потрібну частину на поточну сторінку.');
 const number=label(book,book.page),{parts}=await reader().bookPage(doc,book.name,book.page);
 if(!here())return;
 parts[0].title=(book.name.slice(0,140)+(number?' · с. '+number:''));parts[0].notes='';
 window.mb54Board.assertImportEdit(dialog);
 window.mb54Board.add(parts,book.name);dialog.close();
});
window.mbTextbook={open,wanted,label};
})();
