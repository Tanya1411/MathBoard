/* Exercises that the teacher makes from a solution typed line by line: «Склади розв’язок» and «Знайди помилку».
   The exercise itself stands in the object on the board (orderTask or errorTask holds it instead of an id), so it goes with the lesson file.
   Lines are kept as they were typed, with a slash: (x+1)/2. The picture draws a bar. */
(function(root){
'use strict';
const checker=typeof module==='object'&&module.exports?require('./task-check.js'):root.mbTaskCheck;
const ROWS=12,CHARS=120,ASK=60,WHY=300,CYR='А-Яа-яІіЇїЄєҐґ';
const LIMITS={order:3,error:2};

/* The text of a line → the tree for the board's formula painter */
const LOOK={'а':'a','А':'A','В':'B','с':'c','С':'C','х':'x','Х':'X','у':'y','У':'Y','р':'p','Р':'P'},HIGH='⁰¹²³⁴⁵⁶⁷⁸⁹';
function clean(text){
 return String(text).replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,s=>'^('+[...s].map(c=>c==='⁻'?'−':HIGH.indexOf(c)).join('')+')')
  // A single Cyrillic letter that looks like a Latin one is a variable, unless it is a word: «а також», «у рядку».
  .replace(new RegExp('(?<!['+CYR+'’])[аАВсСхХуУрР](?!['+CYR+'’])','g'),(c,i,all)=>!/[хХ]/.test(c)&&new RegExp('^\\s+['+CYR+']{2}').test(all.slice(i+1))?c:LOOK[c])
  .replace(new RegExp('(?<=['+CYR+'])-(?=['+CYR+'])','g'),'‐').replace(/<=/g,'≤').replace(/>=/g,'≥').replace(/!=|<>/g,'≠').replace(/sqrt/gi,'√')
  .replace(/[-–—‒]/g,'−').replace(/ *[*×⋅∙•·] */g,'·').replace(new RegExp('(?<!['+CYR+']) *([=+−<>≤≥≠]) *','g'),'$1').replace(/ *: */g,(s,i,all)=>new RegExp('['+CYR+']$').test(all.slice(0,i))?': ':':').trim();
}
const letter=new RegExp('['+CYR+']');
const leaf=v=>({t:'c',v});
function closing(s,i){let d=0;for(let k=i;k<s.length;k++){if(s[k]==='(')d++;else if(s[k]===')'&&!--d)return k}return -1}
function build(list,top=true){
 const out=[];let wait='';
 // A root or a power whose contents are still to come: √(…), x^(…).
 const take=inside=>{
  if(wait==='√'){wait='';out.push({t:'r',s:[inside]});return}
  wait='';const base=out.pop();
  if(!base)out.push(...inside);else if(base.t==='pa'&&top)out.push(base,{t:'up',s:[inside]});else out.push({t:'pw',s:[[base],inside]});
 };
 const text=s=>{
  for(let i=0;i<s.length;){
   if(wait){
    if(s[i]==='('){const e=closing(s,i);if(e>0){const inner=s.slice(i+1,e);i=e+1;take(build([inner],false));continue}}
    const m=(wait==='√'?/^(?:\d+(?:,\d+)?|[A-Za-zα-ω])/:/^(?:−?\d+|−?[A-Za-zα-ω])/).exec(s.slice(i));
    if(m){i+=m[0].length;take(build([m[0]],false));continue}
    out.push(leaf(wait));wait='';continue;
   }
   const v=s[i++],last=out.at(-1),near=last?.v===' '?out.at(-2):last;
   if(v==='^'||v==='√'){if(v==='√'||last)wait=v;else out.push(leaf(v));continue}
   // A minus with nothing before it belongs to the number: the figure dash gets no operator spaces.
   if(v==='−'&&(!near||near.t==='c'&&('(=:;,·<>≤≥≠±'.includes(near.v)||near!==last&&letter.test(near.v)))){out.push(leaf('‒'));continue}
   if(v==='·')out.push(leaf(' '),leaf(v),leaf(' '));else out.push(leaf(v));
  }
 };
 for(const part of list){
  if(typeof part==='string')text(part);
  else if(part.p){if(wait)take(build(part.p,false));else out.push({t:'pa',s:[build(part.p,false)]})}
  else{if(wait){out.push(leaf(wait));wait=''}out.push({t:'f',s:[build(part.n,false),build(part.d,false)]})}
 }
 if(wait)out.push(leaf(wait));
 return out;
}
const tree=text=>build(checker.fractions(clean(text)));

/* What may stand on the board. A damaged exercise gives null. */
const line=(v,max=CHARS)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';
function norm(kind,task){
 if(!task||typeof task!=='object'||!Array.isArray(task.rows))return null;
 const rows=task.rows.slice(0,ROWS).map(v=>line(v)),given=line(task.given);
 if(!given||rows.length<LIMITS[kind]||rows.some(v=>!v))return null;
 const out={ask:line(task.ask,ASK)||suggest(given),given,rows,why:line(task.why,WHY),skill:line(task.skill,80)};
 if(kind==='error'){
  if(!Number.isInteger(task.bad)||task.bad<1||task.bad>rows.length)return null;
  out.bad=task.bad;out.fix=line(task.fix);
 }
 return out;
}
const suggest=given=>new RegExp('['+CYR+']{3}').test(given)?'Розв’язати задачу':/[<>≤≥]/.test(given)?'Розв’язати нерівність':/=/.test(given)?/=.*=/.test(given)?'Розв’язати систему':'Розв’язати рівняння':/[a-z]/i.test(given)?'Спростити вираз':'Обчислити';
// The exercise of an object, in the form of the ready ones. Its id is its whole text, for the plans kept by the painters.
const known=new WeakMap();
function exercise(kind,task){
 if(!task||typeof task!=='object')return null;
 const old=known.get(task);if(old?.kind===kind)return old.ex;
 const own=norm(kind,task),ex=own&&{...own,id:'own:'+JSON.stringify(own),own:true};
 known.set(task,{kind,ex});return ex;
}
// What is wrong with a typed exercise, in words for the teacher; '' when it may be put on the board.
function trouble(kind,task){
 const rows=task.rows.map(v=>line(v));
 if(!line(task.given))return 'Запишіть умову: вираз, рівняння або запитання.';
 if(rows.length<LIMITS[kind])return kind==='order'?'Запишіть щонайменше 3 рядки розв’язання.':'Запишіть щонайменше 2 рядки розв’язання.';
 if(kind==='order'){
  const at=rows.map(v=>clean(v).replace(/\s/g,'')),second=at.findIndex((v,i)=>at.indexOf(v)<i);
  if(second>=0)return 'Рядки '+(at.indexOf(at[second])+1)+' і '+(second+1)+' однакові, тож правильний порядок не один. Змініть або приберіть один із них.';
 }
 if(kind==='error'){
  if(!task.bad)return 'Позначте рядок, у якому помилка.';
  if(line(task.fix)&&clean(task.fix)===clean(rows[task.bad-1]))return 'Правильний запис збігається з хибним рядком.';
 }
 return '';
}

/* The list of the teacher's exercises, the same on every device: {kind,task,at}. One taken off the list stays as {…,del:true}, or another device would bring it back.
   What this version does not know is kept as it is: a newer version may have saved it. */
const FORMAT='mathboard-own-exercises',KEEP=500,GONE=200;
const keyOf=v=>JSON.stringify([v.kind,v.task]);
const encode=items=>JSON.stringify({format:FORMAT,version:1,items});
function decode(raw){
 let d=null;try{d=JSON.parse(raw)}catch{}
 if(d?.format!==FORMAT||d.version!==1||!Array.isArray(d.items))throw Error('файл із вправами пошкоджено або його створила новіша версія.');
 return d.items.filter(v=>typeof v?.kind==='string'&&v.task&&typeof v.task==='object'&&Number.isSafeInteger(v.at)&&v.at>=0);
}
// The later word about an exercise wins; the newest stand first.
function merge(...lists){
 const all=new Map(),left={live:KEEP,gone:GONE};
 for(const v of lists.flat()){const k=keyOf(v),old=all.get(k);if(!old||v.at>old.at||v.at===old.at&&v.del&&!old.del)all.set(k,v)}
 return [...all].sort(([a,v],[b,w])=>w.at-v.at||(a<b?-1:1)).map(([,v])=>v).filter(v=>left[v.del?'gone':'live']-->0);
}
// The list of the first version had no times: it is older than anything saved since, in its own order.
const dated=list=>Array.isArray(list)?list.filter(v=>v&&LIMITS[v.kind]&&norm(v.kind,v.task)).map(({kind,task},i,all)=>({kind,task,at:all.length-i})):[];
const api={tree,clean,norm,exercise,trouble,suggest,encode,decode,merge,dated,ROWS,CHARS};
if(typeof module==='object'&&module.exports){module.exports=api;return}
root.mbOwnExercise=api;

/* ---------- The list in this browser, apart for every Google account ---------- */
const OLD='mb-own-exercises-v1',PREFIX='mathboard-own-exercises-v2:',ACTIVE='mathboard-own-exercises-active',UNSENT=':unsent';
const get=k=>{try{return localStorage.getItem(k)}catch{return null}},put=(k,v)=>{try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v);return true}catch{return false}};
const account=()=>get(ACTIVE)||'local';
// What did not fit into the browser is held until the page closes, so that it still gets to the Drive.
let held=[];
function load(id=account()){let list=[];try{list=decode(get(PREFIX+id))}catch{}return merge(list,held)}
function store(list,id=account()){const ok=put(PREFIX+id,encode(list));held=ok?[]:list;return ok}
function adopt(){
 let old=[];const raw=get(OLD);if(!raw)return;
 try{old=dated(JSON.parse(raw))}catch{}
 if(!old.length||store(merge(load(),old))&&put(PREFIX+account()+UNSENT,'1'))put(OLD,null);
}
function change(v,del){
 const all=load(),was=all.find(x=>keyOf(x)===keyOf(v));
 // The clocks of two devices may differ; the word said now is still the last one.
 store(merge(all,[{kind:v.kind,task:v.task,at:Math.max(Date.now(),(was?.at||0)+1),...(del?{del:true}:{})}]));
 put(PREFIX+account()+UNSENT,'1');plan(600);
}
const shown=()=>load().filter(v=>!v.del&&KINDS[v.kind]&&norm(v.kind,v.task));

/* ---------- The same list on the teacher's own Google Drive ---------- */
let running=null,again=false,planned=0,checking=false,missed='';
const drive=()=>root.mbOwnExerciseDrive,ready=()=>!root.mbPupil&&!!drive()?.ready();
const why=e=>/storageQuota/.test(e?.message)?'на Диску бракує місця.':navigator.onLine===false||/мережі|вчасно/.test(e?.message)?'немає стабільного зв’язку.':e?.message||'спробуйте ще раз.';
function plan(delay){clearTimeout(planned);if(ready())planned=setTimeout(sync,delay)}
// Exercises made before the first sign-in join the account; the lists of two accounts never mix.
function join(id){
 const from=account();if(from===id)return;
 const mine=from==='local'?load():[];held=[];
 if(store(merge(load(id),mine),id)&&put(ACTIVE,id)&&from==='local'){put(PREFIX+from,null);put(PREFIX+from+UNSENT,null)}
}
function sync(){
 clearTimeout(planned);
 if(!ready()){mine();return Promise.resolve()}
 if(running){again=true;return running}
 const work=async()=>{
  const session=await drive().session(),id=session.account;adopt();join(id);
  const files=await session.load(),all=merge(load(id),...files.map(f=>decode(f.raw))),raw=encode(all);
  store(all,id);mine();
  if(all.length&&raw!==files[0]?.raw)await session.save(files[0]?.id||'',raw);
  if(encode(load(id))===raw)put(PREFIX+id+UNSENT,null);
 };
 missed='';running=(navigator.locks?.request?navigator.locks.request('mathboard-own-exercises',work):work())
  .catch(e=>{missed=why(e);console.warn('MathBoard exercises sync:',e?.message)}).finally(()=>{running=null;mine();if(again){again=false;plan(300)}});
 cloud();return running;
}
async function meet(){
 if(!root.mbPupil&&!ready()&&root.mbUnifiedAccount?.active()){checking=true;cloud();try{await root.mbUnifiedAccount.renew()}catch{}checking=false}
 return sync();
}
// Google Drive calls this after a sign-in or a renewed access, also when the window is closed.
api.driveChanged=()=>{if(dialog?.open||get(OLD)||get(PREFIX+account()+UNSENT))plan(500)};
window.addEventListener('online',()=>{if(get(PREFIX+account()+UNSENT))plan(1000)});
window.addEventListener('storage',e=>{if(e.key?.startsWith(PREFIX))mine()});
function cloud(){
 if(!dialog?.open)return;
 const [text,label='',run=null,bad=false]=checking||running?['Перевіряємо ваш Google Диск…']:
  !ready()?!root.mbUnifiedAccount||navigator.onLine===false?['']:['Увійдіть через Google, щоб ваші вправи були на всіх ваших пристроях.','Увійти',()=>{dialog.close();root.mbUnifiedAccount.open()}]:
  missed?['Google Диск недоступний: '+missed,'Ще раз',sync,true]:
  shown().length?['☁ Ваші вправи є на вашому Google Диску, відкриються на всіх ваших пристроях.']:[''];
 ui.cloud.hidden=!text;ui.cloudText.textContent=text;ui.cloud.toggleAttribute('data-bad',bad);ui.cloudDo.hidden=!label;ui.cloudDo.textContent=label;ui.cloudDo.onclick=run;
}

/* Window of the teacher: a new exercise, or one that stands on the board */
const KINDS={order:'Склади розв’язок',error:'Знайди помилку'};
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(v=>v!=null));return el};
let dialog=null,ui=null,card=null,kind='order',rows=[],bad=0,chosen=false,last=null,timer=0;

function style(){
 document.head.append($('style',{textContent:`
#mb-own-exercise{width:min(1080px,96vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
#mb-own-exercise::backdrop{background:#0006}
#mb-own-exercise [hidden]{display:none!important}
#mb-own-exercise header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-own-exercise h2{margin:0;font-size:18px}
#mb-own-exercise button{font:inherit;color:inherit;cursor:pointer}
#mb-own-exercise header button,#mb-own-exercise .mboe-drop{flex:none;width:40px;height:40px;padding:0;border:0;background:none;font-size:24px;line-height:1}
#mb-own-exercise .mboe-drop{opacity:.7}
#mb-own-exercise .mboe-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin-top:10px;align-items:start}
#mb-own-exercise .mboe-form{display:grid;gap:12px}
#mb-own-exercise .mboe-kinds{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0;padding:0;border:0}
#mb-own-exercise .mboe-kinds label{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 12px;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;cursor:pointer}
#mb-own-exercise .mboe-kinds label:has(:checked){border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent);font-weight:600}
#mb-own-exercise .mboe-title{display:block;margin-bottom:4px;font-weight:600}
#mb-own-exercise .mboe-plain{width:100%;min-height:44px;box-sizing:border-box;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:16px/1.35 system-ui,sans-serif;resize:vertical}
#mb-own-exercise .mbf-field{display:flex;flex:1;min-width:0;min-height:44px;padding:0 8px;border:1px solid var(--line);border-radius:10px;background:var(--bg);font:18px system-ui,sans-serif}
html #mb-own-exercise .mbf-field.mbf-field input{font:18px system-ui,sans-serif;color:inherit}
#mb-own-exercise .mbf-field.mbf-plain{padding:0}html #mb-own-exercise .mbf-field.mbf-plain input{height:42px;padding:0 10px}
#mb-own-exercise .mbf-field:focus-within{outline:2px solid var(--accent);outline-offset:-1px}
#mb-own-exercise ol{list-style:none;margin:0;padding:0;display:grid;gap:6px}
#mb-own-exercise li{display:flex;align-items:center;gap:6px}
#mb-own-exercise li>b{flex:none;width:20px;text-align:center}
#mb-own-exercise li>i{flex:none;width:18px;text-align:center;font:bold 18px system-ui}
#mb-own-exercise li>i[data-s=ok]{color:#16a34a}#mb-own-exercise li>i[data-s=bad]{color:#dc2626}
#mb-own-exercise .mboe-bad{flex:none;display:flex;align-items:center;gap:5px;min-height:44px;padding:0 4px;font-size:14px;cursor:pointer}
#mb-own-exercise li[data-bad] .mbf-field{border-color:#dc2626;box-shadow:inset 0 0 0 1px #dc2626}
#mb-own-exercise .mboe-keys{display:flex;flex-wrap:wrap;gap:6px}
#mb-own-exercise .mboe-keys button{display:grid;place-items:center;min-width:42px;height:42px;padding:0 8px;border:1px solid var(--line);border-radius:9px;background:var(--bg);font-size:16px}
#mb-own-exercise .mboe-row{display:flex;flex-wrap:wrap;gap:8px}
#mb-own-exercise .mboe-row button,#mb-own-exercise .mboe-add{min-height:44px;padding:0 16px;border:1px solid var(--line);border-radius:10px;background:none}
#mb-own-exercise .mboe-row .mboe-main{flex:1;border-color:#1d4ed8;background:#1d4ed8;color:#fff;font-weight:600}
#mb-own-exercise .mboe-view{position:sticky;top:0;display:grid;gap:10px}
#mb-own-exercise canvas{display:block;width:100%;border-radius:8px;background:#f1f5f9}
#mb-own-exercise .mboe-note{margin:0;font-size:14px}#mb-own-exercise .mboe-note[data-bad]{color:#dc2626}
#mb-own-exercise summary{min-height:32px;cursor:pointer;font-weight:600}
#mb-own-exercise .mboe-mine{display:grid;gap:6px;margin-top:6px;max-height:46vh;overflow:auto;padding:2px}
#mb-own-exercise .mboe-cloud{display:flex;align-items:center;gap:8px;margin:0;font-size:13px;color:var(--muted)}#mb-own-exercise .mboe-cloud[data-bad]{color:#dc2626}
#mb-own-exercise :is(.mboe-cloud,.mboe-gone) button{flex:none;min-height:40px;padding:0 12px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font-size:14px}
#mb-own-exercise .mboe-gone{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;font-size:14px}
#mb-own-exercise .mboe-mine div{display:flex;gap:6px}
#mb-own-exercise .mboe-mine div>:first-child{flex:1;min-width:0;min-height:44px;padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);text-align:left;overflow-wrap:anywhere}
#mb-own-exercise .mboe-mine small{display:block;opacity:.75}
#mb-own-exercise :focus-visible{outline:2px solid var(--accent);outline-offset:1px}html #mb-own-exercise .mbf-field input:focus-visible{outline:none}
@media(max-width:760px){#mb-own-exercise .mboe-body{grid-template-columns:minmax(0,1fr)}#mb-own-exercise .mboe-view{position:static}#mb-own-exercise li{flex-wrap:wrap}#mb-own-exercise .mboe-bad{order:1;width:100%;padding-left:28px;min-height:36px}}`}));
}
const fieldOf=(label,placeholder='')=>{const f=root.mbFractions.field({label,placeholder,maxLength:CHARS});f.root.addEventListener('focusin',()=>{last=f});f.root.addEventListener('input',e=>{if(e.target===f.root)changed()});return f};
const titled=(title,...children)=>$('div',{},$('span',{className:'mboe-title',textContent:title}),...children);
function make(){
 style();
 const radio=value=>$('label',{},$('input',{type:'radio',name:'mboe-kind',value,onchange:()=>{kind=value;paint();changed()}}),KINDS[value]);
 const plain=(tag,label,max)=>{const el=$(tag,{className:'mboe-plain',maxLength:max,oninput:()=>changed()});el.setAttribute('aria-label',label);return el};
 ui={kinds:$('fieldset',{className:'mboe-kinds'},radio('order'),radio('error')),ask:plain('input','Що зробити',ASK),given:fieldOf('Умова','наприклад, (x+2)^2-x^2'),list:$('ol'),
  add:$('button',{type:'button',className:'mboe-add',textContent:'+ Рядок',onclick:()=>addRow()}),fix:fieldOf('Як правильно'),why:plain('textarea','Пояснення',WHY),
  skill:$('select',{className:'mboe-plain'}),view:$('canvas'),note:$('p',{className:'mboe-note'}),hint:$('p',{className:'mboe-note'}),
  main:$('button',{type:'button',className:'mboe-main',onclick:submit}),mine:$('details',{},$('summary'),$('div',{className:'mboe-mine'}))};
 ui.cloud=$('p',{className:'mboe-cloud',hidden:true},ui.cloudText=$('span'),ui.cloudDo=$('button',{type:'button'}));ui.cloudText.setAttribute('aria-live','polite');
 ui.kinds.setAttribute('aria-label','Вид вправи');ui.skill.setAttribute('aria-label','Тема');ui.why.rows=2;ui.view.setAttribute('role','img');ui.view.setAttribute('aria-label','Вправа на дошці з відповіддю');
 ui.note.setAttribute('role','alert');ui.hint.setAttribute('role','status');ui.skill.onchange=()=>changed();
 const groups=new Map();
 for(const t of root.mbTopicTasks.topics){if(!groups.has(t.grade))groups.set(t.grade,$('optgroup',{label:t.grade+' клас'}));groups.get(t.grade).append(new Option(t.title,t.title))}
 ui.skill.append(new Option('Без теми',''),...groups.values());
 const sign=(text,put,title)=>{const b=$('button',{type:'button',textContent:text,title,onclick:()=>last?.insert(put)});b.setAttribute('aria-label',title);b.onpointerdown=e=>e.preventDefault();return b};
 const keys=$('div',{className:'mboe-keys'},root.mbFractions.button(()=>last||ui.given),sign('xⁿ','^','Степінь'),sign('√','√','Корінь'),sign('(','(','Відкрити дужку'),sign(')',')','Закрити дужку'),sign('·','·','Помножити'),sign('=','=','Дорівнює'),sign('≠','≠','Не дорівнює'),sign('≤','≤','Не більше'),sign('≥','≥','Не менше'));
 ui.fixPart=titled('Як правильно (необов’язково)',ui.fix.root);
 dialog=$('dialog',{id:'mb-own-exercise'},$('header',{},ui.head=$('h2'),$('button',{type:'button',textContent:'×',ariaLabel:'Закрити',onclick:()=>dialog.close()})),
  $('div',{className:'mboe-body'},$('div',{className:'mboe-form'},ui.kinds,titled('Умова',ui.given.root),titled('Розв’язання, кожен крок в окремому рядку',ui.list,ui.hint),ui.add,keys,ui.fixPart,
   titled('Пояснення, яке учень побачить після відповіді (необов’язково)',ui.why),titled('Що зробити',ui.ask),titled('Тема, щоб помилка потрапила в розминку',ui.skill)),
   $('div',{className:'mboe-view'},titled('Вправа з відповіддю',ui.view),ui.note,$('div',{className:'mboe-row'},ui.main),ui.mine,ui.cloud)));
 dialog.setAttribute('aria-label','Власна вправа');
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 dialog.addEventListener('close',()=>{card=gone=null;clearTimeout(timer)});
 document.body.append(dialog);
}
function row(value=''){
 const f=fieldOf('Рядок розв’язання'),item={f};f.value=value;
 f.root.addEventListener('keydown',e=>{
  if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
  const i=rows.indexOf(item);
  if(e.key==='Enter'){e.preventDefault();if(i===rows.length-1)addRow();else rows[i+1].f.focus()}
  else if(e.key==='Backspace'&&!f.value&&rows.length>1){e.preventDefault();drop(item);rows[Math.max(0,i-1)].f.focus()}
 });
 // A whole solution pasted at once takes a line for every step.
 f.root.addEventListener('paste',e=>{
  const list=(e.clipboardData?.getData('text')||'').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);if(list.length<2)return;
  e.preventDefault();e.stopPropagation();const i=rows.indexOf(item),room=ROWS-rows.length+(f.value?0:1);
  const fresh=list.slice(0,room).map(v=>row(v.slice(0,CHARS))),at=f.value?i+1:i;
  const wrong=rows[bad-1];rows.splice(at,f.value?0:1,...fresh);rows=rows.filter(r=>r.f.value.trim());bad=rows.indexOf(wrong)+1;chosen&&=bad>0;paint();fresh.at(-1)?.f.focus();changed();
 },true);
 item.mark=$('i');item.bad=$('input',{type:'radio',name:'mboe-bad',onchange:()=>{bad=rows.indexOf(item)+1;chosen=true;paint();changed()}});
 item.pick=$('label',{className:'mboe-bad'},item.bad,'помилка');item.n=$('b');
 item.el=$('li',{},item.n,f.root,item.mark,item.pick,$('button',{type:'button',className:'mboe-drop',textContent:'×',title:'Прибрати рядок',ariaLabel:'Прибрати рядок',onclick:()=>drop(item)}));
 return item;
}
function addRow(){if(rows.length>=ROWS)return;const item=row();rows.push(item);paint();item.f.focus();changed()}
function drop(item){
 const i=rows.indexOf(item);if(i<0||rows.length<2)return;
 rows.splice(i,1);if(bad===i+1){bad=0;chosen=false}else if(bad>i+1)bad--;paint();changed();
}
function paint(){
 for(const el of ui.kinds.querySelectorAll('input'))el.checked=el.value===kind;
 rows.forEach((r,i)=>{r.n.textContent=i+1;r.bad.checked=bad===i+1;r.pick.hidden=kind!=='error';r.el.toggleAttribute('data-bad',kind==='error'&&bad===i+1)});
 if(ui.list.children.length!==rows.length||rows.some((r,i)=>ui.list.children[i]!==r.el))ui.list.replaceChildren(...rows.map(r=>r.el));
 ui.add.hidden=rows.length>=ROWS;ui.fixPart.hidden=kind!=='error';
}
// Empty lines are left out; the number of the wrong line follows.
function typed(){
 const full=rows.filter(r=>r.f.value.trim());
 return {ask:ui.ask.value,given:ui.given.value,rows:full.map(r=>r.f.value.trim()),why:ui.why.value,skill:ui.skill.value,...(kind==='error'?{bad:bad?full.indexOf(rows[bad-1])+1:0,fix:ui.fix.value}:{})};
}
// The checker of the solutions line by line reads what it can; the teacher decides in any case.
function review(){
 const full=rows.filter(r=>r.f.value.trim()),given=ui.given.value.trim();let hint='';
 for(const r of rows){r.mark.textContent='';r.mark.title='';r.mark.dataset.s=''}
 if(given&&full.length){
  const unfinished=full.some(r=>r.f.unfinished)||ui.given.unfinished,marks=unfinished?[]:root.mbSteps.check([{expr:given},...full.map(r=>({expr:r.f.value.trim()}))]).slice(1);
  marks.forEach((m,i)=>{const s=m.s==='ok'||m.s==='bad'?m.s:'';full[i].mark.dataset.s=s;full[i].mark.textContent=s?s==='ok'?'✓':'✗':'';full[i].mark.title=s==='ok'?'Рядок правильний':m.note||''});
  const at=marks.findIndex(m=>m.s==='bad');
  if(kind==='error'&&at>=0&&!chosen){bad=rows.indexOf(full[at])+1;paint()}
  const n=at<0?0:rows.indexOf(full[at])+1;
  if(kind==='order'&&n)hint='Рядок '+n+' не випливає з попередніх. '+marks[at].note;
  else if(kind==='error'&&n&&bad!==n)hint='Дошка бачить помилку в рядку '+n+'. '+marks[at].note;
  else if(kind==='error'&&bad&&marks.length&&marks.every(m=>m.s==='ok'))hint='Дошка помилки не бачить: усі рядки рівні умові.';
  else if(kind==='error'&&n&&ui.fix.value.trim()&&!ui.fix.unfinished&&root.mbSteps.check([{expr:given},{expr:ui.fix.value.trim()}])[1].s==='bad')hint='Запис у полі «Як правильно» теж не збігається з умовою.';
 }
 // After the wrong line the solution goes on from it, or there would be two mistakes.
 if(kind==='error'&&!hint&&bad&&full.every(r=>!r.f.unfinished)){
  const from=full.indexOf(rows[bad-1]),next=from<0?-1:root.mbSteps.check(full.slice(from).map(r=>({expr:r.f.value.trim()}))).findIndex(m=>m.s==='bad');
  if(next>0)hint='Рядок '+(rows.indexOf(full[from+next])+1)+' не випливає з хибного рядка '+bad+', тож помилок буде дві. Перепишіть його так, ніби рядок '+bad+' правильний.';
 }
 ui.hint.textContent=hint;ui.hint.toggleAttribute('data-bad',!!hint);
}
function picture(){
 const task=typed(),shown=norm(kind,task),view=ui.view;
 ui.ask.placeholder=task.given.trim()?suggest(task.given):'';
 view.parentElement.hidden=!shown;if(!shown)return;
 const size=root.mb19.exerciseSize(kind,shown),w=view.parentElement.clientWidth,h=Math.min(w*size.h/size.w,root.innerHeight*.6),k=Math.min(3,Math.max(2,root.devicePixelRatio||1));
 view.style.height=h+'px';view.width=w*k;view.height=h*k;const c=view.getContext('2d');c.scale(k,k);
 if(kind==='order')root.mb19.previewOrderSteps(c,shown,w,h);else root.mb19.previewFindError(c,shown,w,h,[shown.bad]);
}
function changed(){ui.note.textContent='';ui.note.toggleAttribute('data-bad',false);clearTimeout(timer);timer=setTimeout(()=>{if(dialog.open){review();picture()}},150)}
function fill(next,task){
 kind=next;const t=task||{};bad=t.bad||0;chosen=!!bad;last=null;
 ui.given.value=t.given||'';ui.ask.value=t.ask&&t.ask!==suggest(t.given||'')?t.ask:'';ui.fix.value=t.fix||'';ui.why.value=t.why||'';
 ui.skill.value=t.skill||'';if(ui.skill.selectedIndex<0)ui.skill.value='';
 rows=(t.rows||['','','']).map(v=>row(v));paint();changed();
}
let gone=null,painted='';
function mine(){
 if(!dialog?.open)return;
 cloud();
 // The rows are made anew only when they change, or a press in that moment would be lost.
 const list=shown(),[head,body]=ui.mine.children,now=JSON.stringify([list,gone]);if(now===painted)return;
 painted=now;ui.mine.hidden=!list.length&&!gone;head.textContent='Мої вправи: '+list.length;
 const back=gone&&$('p',{className:'mboe-gone'},$('span',{textContent:'Вправу прибрано зі списку'+(account()==='local'?'.':' на всіх ваших пристроях.')}),$('button',{type:'button',textContent:'Повернути',onclick:()=>{const v=gone;gone=null;change(v);mine()}}));
 body.replaceChildren(...(back?[back]:[]),...list.map(v=>$('div',{},$('button',{type:'button',onclick:()=>{fill(v.kind,v.task);ui.given.focus()}},...root.mbFractions.draw(v.task.given,false),$('small',{textContent:KINDS[v.kind]+', рядків: '+v.task.rows.length})),
  $('button',{type:'button',className:'mboe-drop',textContent:'×',title:'Прибрати зі списку',ariaLabel:'Прибрати зі списку',onclick:()=>{gone=v;change(v,true);mine()}}))));
}
function say(text){ui.note.textContent=text;ui.note.toggleAttribute('data-bad',true);ui.note.scrollIntoView({block:'nearest'})}
function submit(){
 clearTimeout(timer);review();picture();
 const open=[ui.given,...rows.map(r=>r.f),...(kind==='error'?[ui.fix]:[])].find(f=>f.unfinished);
 if(open){say('У дробі бракує чисельника або знаменника.');open.focus();return}
 const draft=typed(),wrong=trouble(kind,draft);if(wrong){say(wrong);return}
 const task=norm(kind,draft),old=card&&root.mb19.exerciseCard(card);
 if(card&&!old){say('Цієї вправи на сторінці вже немає. Закрийте вікно й створіть її знову: вона є в «Моїх вправах».');remember(task);mine();return}
 if(card?!root.mb19.saveExercise(card,kind,task):!root.mb19[kind==='order'?'addOrderSteps':'addFindError'](task)){say('Не вдалося зберегти: вправу закрито для змін.');return}
 remember(task);ui.done=true;dialog.close();
}
const remember=task=>change({kind,task});
api.open=(next='order',it=null)=>{
 if(root.mbPupil||document.querySelector('dialog[open]'))return;
 if(!dialog)make();
 card=it;const own=it&&(it.kind==='order-steps'?['order',it.orderTask]:['error',it.errorTask]);
 ui.head.textContent=it?'Змінити вправу':'Власна вправа';ui.main.textContent=it?'Зберегти зміни':'Поставити на дошку';
 dialog.showModal();
 // A new exercise goes on from what was left in the window, unless it is already on the board.
 if(own)fill(own[0],own[1]);else if(!rows.length||ui.done)fill(next);else{kind=next;paint();changed()}
 ui.done=!!it;adopt();mine();dialog.scrollTop=0;ui.given.focus();void meet();
};
})(typeof window==='object'?window:globalThis);
