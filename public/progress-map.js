/* «Карта прогресу»: one page about a pupil. Which lessons are behind, which topics are learned and where mistakes remain.
   It only reads what MathBoard has already gathered: the lasting board with its lessons put away, homework, flash cards and
   the schedule. Nothing is filled in by hand and nothing is stored. What could not be read is named, never taken for success. */
(function(root){
'use strict';
// The same border as in the warm-up (topic-tasks.js); fewer tasks than ENOUGH prove nothing yet.
const GOOD=.8,ENOUGH=3;
const plain=v=>String(v).trim().toLocaleLowerCase('uk');
const add=(out,more)=>{for(const [topic,[right,total]] of Object.entries(more||{})){const row=out[topic]??=[0,0];row[0]+=right;row[1]+=total}return out};
const mark=(right,total)=>right/total<GOOD?'weak':total<ENOUGH?'few':'good';
const LESSON={past:['✓','Пройдено'],work:['✎','Учень працює'],open:['○','Відкрито, роботи учня ще немає'],shut:['–','Попереду']};
const NO_TOPIC='Інші задачі';

/* `d`: {name, day, held, lessons:[{title,state,at,right,total,empty,board}], topics:{title:[right,total]},
   maybe:{title:[right,total]}, works:[{right,total,wait}],
   cards:[{title,known,confused,learning,unseen}], missing:[text], notes:[text]}. `maybe` are answers on the board that
   the teacher may have counted in a grade already: of the two counts the more careful one is shown. Gives one plan for the window and for the picture. */
function build(d){
 const rank=['weak','few','good'],doubt=[],topics={...d.topics};
 for(const [t,[r,n]] of Object.entries(d.maybe||{})){
  const [right,total]=topics[t]||[0,0];if(!n)continue;
  if(!total||rank.indexOf(mark(right+r,total+n))<rank.indexOf(mark(right,total)))topics[t]=[right+r,total+n];if(total)doubt.push(t);
 }
 const rows=Object.entries(topics).filter(([t,[,n]])=>n>0&&t!==NO_TOPIC).map(([text,[right,total]])=>({text,side:right+' з '+total,part:right/total,kind:mark(right,total),total}))
  .sort((a,b)=>a.part-b.part||b.total-a.total||a.text.localeCompare(b.text,'uk'));
 const of=kind=>rows.filter(r=>r.kind===kind),weak=of('weak'),few=of('few'),good=of('good').reverse();
 const groups=[['Ще є помилки','✗','weak',weak],['Мало даних, щоб судити','?','few',few],['Засвоєно','✓','good',good]].filter(g=>g[3].length).map(([title,sign,kind,rows])=>({title,sign,kind,rows}));
 const past=d.lessons.filter(l=>l.state==='past').length,other=topics[NO_TOPIC];
 const lessons=d.lessons.map(l=>{
  const [sign,word]=LESSON[l.state],more=[word];
  if(l.at)more[0]+=', прибрано '+l.at;
  if(l.empty)more.push('записів учня немає');
  if(l.total)more.push('правильно '+l.right+' з '+l.total);
  if(l.board)more.push('група «'+l.board+'»');
  return {text:l.title,note:more.join(' · '),sign,kind:l.state,...(l.total?{part:l.right/l.total,tone:mark(l.right,l.total)}:{})};
 });
 const cards=d.cards.map(c=>({text:c.title,note:['знає '+c.known+' з '+(c.known+c.confused+c.learning+c.unseen),c.confused&&'плутає '+c.confused,c.learning&&'ще вчить '+c.learning].filter(Boolean).join(' · '),sign:c.confused?'✗':c.known&&!c.learning&&!c.unseen?'✓':'✎',kind:c.confused?'weak':c.known&&!c.learning&&!c.unseen?'good':'few'}));
 const wait=d.works.reduce((n,w)=>n+(w.wait||0),0);
 return {name:d.name,day:d.day,missing:d.missing,
  stats:[['Пройдено уроків',past],['Тем засвоєно',good.length],['Тем із помилками',weak.length],['Оцінено робіт',d.works.length],...(d.held?[['Проведено занять',d.held]]:[])],
  sections:[
   {title:'Теми',groups,empty:'Ще немає жодної перевіреної відповіді, тому про теми судити рано.',note:[other?.[1]?'Задачі без теми: правильно '+other[0]+' з '+other[1]+'.':'',wait?'Чекають на перевірку вчителя: '+wait+'.':''].filter(Boolean).join(' ')},
   {title:'Уроки',groups:lessons.length?[{rows:lessons}]:[],empty:'На постійній дошці ще немає уроків.'},
   ...(cards.length?[{title:'Картки формул',groups:[{rows:cards}],note:'Тут учень сам позначає, чи згадав формулу.'}]:[])],
  notes:['Засвоєно: щонайменше '+ENOUGH+' перевірені відповіді з теми, і правильних 80 % або більше. Рахуються домашні, задачі й вправи на дошці.','Розв’язання від руки, яких ніхто не оцінив, на карту не потрапляють.',...(doubt.length?['Частину домашнього вчитель оцінив окремо від дошки, тож деякі задачі могли б порахуватися двічі. Тут узято обережніший підрахунок: '+doubt.join(', ')+'.']:[]),...d.notes]};
}
if(typeof module==='object'&&module.exports){module.exports={build};return}

/* ---------- Gathering ---------- */
// At most four at once: a board may keep two hundred lessons.
async function each(list,fn){const out=[],queue=list.map((x,i)=>[x,i]);await Promise.all([1,2,3,4].map(async()=>{for(let next;(next=queue.shift());)out[next[1]]=await fn(next[0])}));return out}
const kept=new Map();
async function keptLesson(sid,l,read){
 const key=[sid,l.id,l.size].join();if(!kept.has(key)){if(kept.size>300)kept.clear();kept.set(key,read(l.id).then(d=>{const one=JSON.parse(d.raw);return {page:one.pages[0],meta:one.lessonV4?.pages?.[0]}}).catch(e=>{kept.delete(key);throw e}))}
 return kept.get(key);
}
const answered=o=>o.studentWork===true||!!o.mbTaskReply||o.errorPicks?.length>0||o.orderTouched===true||o.orderChecked===true;
async function board(s,group){
 const [saved,{lessons:past,read}]=await Promise.all([root.mbLasting.read(s.id),root.mbLasting.archived(s.id)]),b=saved?JSON.parse(saved.raw):{pages:[]},plan=b.lessonV4?.pages||[],parts=[],lessons=[];
 const here=new Set(b.pages.flat().map(o=>o._id)),day=at=>new Date(at).toLocaleDateString('uk-UA',{day:'numeric',month:'long'});
 // Nobody knows whose answers the objects on the board of a group keep.
 const judge=(page,meta)=>{if(group)return {board:s.name};for(const p of root.mbHomeworkParts(page,meta))parts.push({key:p.key,topics:root.mbPageResults(p.objects).topics});const {count}=root.mbPageResults(page);const sum=i=>Object.values(count).reduce((n,c)=>n+c[i],0);return {right:sum(0),total:sum(1)}};
 const pages=group?[]:await each(past,l=>keptLesson(s.id,l,read));
 // A lesson that is on the board again counts once.
 past.forEach((l,i)=>{const page=pages[i]?.page.filter(o=>!here.has(o._id));lessons.push({title:l.title,state:'past',at:day(l.at),empty:!group&&!l.pupil&&!page.some(answered),...judge(page,pages[i]?.meta)})});
 b.pages.forEach((page,i)=>{
  if(!page.length)return;
  const found=judge(page,plan[i]),state=plan[i]?.access==='closed'?'shut':!group&&(found.total||page.some(answered))?'work':'open';
  lessons.push({title:plan[i]?.title||'Сторінка '+(i+1),state,...found});
 });
 return {lessons,parts};
}
// `s`: {id,name,board,groups:[{id,name}],twins,held}
async function collect(s){
 const d={name:s.name,day:new Date().toLocaleDateString('uk-UA',{day:'numeric',month:'long',year:'numeric'}),held:s.held,lessons:[],topics:{},maybe:{},works:[],cards:[],missing:[],notes:[]};
 const part=(what,run)=>run().catch(e=>{console.warn('MathBoard progress map:',e?.message);d.missing.push(what)});
 const own=[],shared=[],parts=[],inGroups=[];let crowd=false,handed=[];
 await Promise.all([
  s.board&&part('постійна дошка',async()=>{const b=await board(s,false);own.push(...b.lessons);parts.push(...b.parts)}),
  // Without this list a grade cannot be matched, and the careful count is used.
  s.board&&root.mbLasting.handed(s.id).then(list=>{handed=list},e=>console.warn('MathBoard progress map:',e?.message)),
  s.board&&part('хто відповідав на дошці',async()=>{crowd=(await root.mbLasting.answers(s.id)).length>1}),
  ...s.groups.map((g,i)=>part('дошка групи «'+g.name+'»',async()=>{
   const [b,answers]=await Promise.all([board(g,true),root.mbHomework.groupTopics(g.id)]);shared[i]=b.lessons;inGroups.push(answers.of(s.name));
  })),
  part('домашні роботи',async()=>{const p=await root.mbHomework.progress(s.name);add(d.topics,p.topics);d.works=p.works}),
  root.mbFlashCards?.overview&&part('картки формул',async()=>{
   const sets=await Promise.all([s,...s.groups].map(async x=>(await root.mbTeacher.call('cards-read',{sid:x.id})).rows.filter(r=>x===s||plain(r.name)===plain(s.name))));
   for(const row of sets.flat()){const view=root.mbFlashCards.overview(row.cards),many=sets.flat().length>1;
    for(const t of view.topics)if(t.known.length+t.learning.length+t.confused.length)d.cards.push({title:t.title+(many&&row.name?' ('+row.name+')':''),known:t.known.length,learning:t.learning.length,confused:t.confused.length,unseen:t.unseen.length})}
  })]);
 // The teacher's grade of a homework stands instead of what the board counted there, topic by topic. Of two grades of
 // the same homework the newest counts. A grade that names no homework of this board may repeat any of them.
 const grades=new Map(),loose={};
 for(const w of [...d.works].filter(w=>w.graded).sort((a,b)=>b.at-a.at)){
  const key=handed.find(x=>x.ids.includes(w.id))?.key;
  if(!key)Object.assign(loose,w.graded);
  else if(!grades.has(key))grades.set(key,w.graded);
  else{for(const [t,[r,n]] of Object.entries(w.graded)){const row=d.topics[t];if(row){row[0]-=r;row[1]-=n}}d.works=d.works.filter(x=>x!==w)}
 }
 const graded=Object.assign({},loose,...grades.values()),has=(o,t)=>!!o&&Object.hasOwn(o,t);
 for(const {key,topics} of parts)for(const [t,row] of Object.entries(topics))if(!has(grades.get(key),t))add(key&&has(loose,t)?d.maybe:d.topics,{[t]:row});
 for(const topics of inGroups)for(const [t,row] of Object.entries(topics))add(has(graded,t)?d.maybe:d.topics,{[t]:row});
 d.lessons=[...own,...shared.flat().filter(Boolean)];
 if(s.groups.length)d.notes.push('З дошки групи враховано лише вправи «Знайди помилку» і «Склади розв’язок»: про інші відповіді там невідомо, чиї вони.');
 if(crowd)d.notes.push('На цій постійній дошці відповідали кілька людей, тож серед результатів можуть бути чужі.');
 if(s.twins)d.notes.push('У списку є ще хтось з іменем «'+s.name+'»: їхні домашні можуть змішатися.');
 return build(d);
}

/* ---------- The window ---------- */
function view(h,map){
 const bar=(part,kind)=>h('i',{class:'pm-bar pm-'+kind,style:'--part:'+Math.round(part*100)+'%','aria-hidden':'true'});
 const row=(r,sign)=>h('li',{class:'pm-'+r.kind},h('b',{class:'pm-sign','aria-hidden':'true',text:r.sign||sign}),h('span',{class:'pm-text'},r.text,r.note&&h('small',{text:r.note})),r.part!==undefined&&bar(r.part,r.tone||r.kind),r.side&&h('b',{class:'pm-side',text:r.side}));
 return h('article',{class:'pm-page','aria-label':'Карта прогресу: '+map.name},
  h('header',{},h('h2',{text:map.name}),h('small',{text:'Карта прогресу, '+map.day})),
  map.missing.length>0&&h('p',{class:'pm-missing',role:'alert',text:missing(map)}),
  h('div',{class:'pm-stats'},map.stats.map(([label,value])=>h('div',{},h('strong',{text:String(value)}),h('small',{text:label})))),
  map.sections.map(s=>h('section',{'aria-label':s.title},h('h3',{text:s.title}),
   s.groups.length?s.groups.map(g=>[g.title&&h('h4',{class:'pm-'+g.kind,text:g.title+': '+g.rows.length}),h('ul',{},g.rows.map(r=>row(r,g.sign)))]).flat():h('p',{text:s.empty}),s.note&&h('p',{class:'pm-soft',text:s.note}))),
  map.notes.map(text=>h('p',{class:'pm-soft',text})));
}
const missing=map=>'Не вдалося завантажити: '+map.missing.join(', ')+'. Карта неповна.';
const CSS=`
.pm-page{display:grid;gap:14px;width:100%;max-width:760px;margin:0 auto;--weak:#d8504a;--few:#8a8f98;--good:#2e9e5b}
.pm-page :is(h2,h3,h4,p,ul){margin:0;padding:0}.pm-page h2{font-size:22px;overflow-wrap:anywhere}.pm-page h3{font-size:17px;margin-bottom:6px}.pm-page h4{font-size:14px;margin:10px 0 4px}
.pm-page .pm-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}.pm-page .pm-stats>div{display:grid;padding:8px 12px;border:1px solid var(--line);border-radius:10px}.pm-page .pm-stats strong{font-size:24px;line-height:1.2}
.pm-page ul{list-style:none}.pm-page li{display:grid;grid-template-columns:22px minmax(0,1fr) auto auto;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line)}
.pm-page .pm-text{overflow-wrap:anywhere}.pm-page .pm-text small{display:block}.pm-page .pm-side{min-width:58px;text-align:right}
.pm-page .pm-bar{width:110px;height:8px;border-radius:9px;background:linear-gradient(to right,var(--tone) var(--part),color-mix(in srgb,var(--ink) 18%,transparent) 0)}
.pm-page .pm-weak{--tone:var(--weak)}.pm-page .pm-few,.pm-page .pm-open,.pm-page .pm-shut{--tone:var(--few)}.pm-page .pm-good,.pm-page .pm-past{--tone:var(--good)}.pm-page .pm-work{--tone:var(--accent)}
.pm-page .pm-sign{color:var(--tone);text-align:center}.pm-page .pm-shut .pm-text{color:var(--muted)}
.pm-page .pm-soft{margin-top:6px;font-size:13px;color:var(--muted)}.pm-page .pm-missing{padding:8px 12px;border:1px solid var(--weak);border-radius:10px}
@media(max-width:600px){.pm-page .pm-bar{width:56px}.pm-page .pm-stats{grid-template-columns:1fr 1fr}}`;

/* ---------- The picture for parents ---------- */
const INK='#172033',SOFT='#5b6474',LINE='#d9dee7',TONE={weak:'#d8504a',few:'#8a8f98',good:'#2e9e5b',past:'#2e9e5b',work:'#1d4ed8',open:'#8a8f98',shut:'#8a8f98'};
function picture(map){
 const W=1080,P=56,c=document.createElement('canvas').getContext('2d'),steps=[];let y=P;
 const font=(size,bold)=>(bold?'700 ':'400 ')+size+'px system-ui,sans-serif';
 const lines=(text,width)=>{const out=[];let line='';for(const word of String(text).split(/\s+/)){const next=line?line+' '+word:word;if(line&&c.measureText(next).width>width){out.push(line);line=word}else line=next}out.push(line);return out};
 const write=(text,{x=P,width=W-P-x,size=26,bold=false,color=INK,gap=1.35}={})=>{c.font=font(size,bold);for(const line of lines(text,width)){const at=y+size;steps.push(()=>{c.font=font(size,bold);c.fillStyle=color;c.fillText(line,x,at)});y+=size*gap}};
 const box=(x,top,w,h,r,color)=>steps.push(()=>{c.fillStyle=color;c.beginPath();c.roundRect(x,top,w,h,r);c.fill()});
 write(map.name,{size:46,bold:true});write('Карта прогресу, '+map.day,{color:SOFT});y+=14;
 if(map.missing.length){write(missing(map),{color:TONE.weak,bold:true});y+=14}
 const gap=14,w=(W-2*P-gap*(map.stats.length-1))/map.stats.length,top=y;let low=y;
 map.stats.forEach(([label,value],i)=>{const x=P+i*(w+gap);y=top+12;write(value,{x:x+16,width:w-24,size:40,bold:true});write(label,{x:x+16,width:w-24,size:20,color:SOFT});low=Math.max(low,y+12)});
 steps.unshift(()=>{c.fillStyle='#f1f4f9';map.stats.forEach((_,i)=>{c.beginPath();c.roundRect(P+i*(w+gap),top,w,low-top,14);c.fill()})});y=low+26;
 for(const s of map.sections){
  write(s.title,{size:34,bold:true});y+=4;
  if(!s.groups.length)write(s.empty,{color:SOFT});
  for(const g of s.groups){
   if(g.title){y+=8;write(g.title+': '+g.rows.length,{bold:true,color:TONE[g.kind]})}
   for(const r of g.rows){
    const start=y,hasBar=r.part!==undefined,tone=TONE[r.tone||r.kind];y+=8;
    const first=y;write(r.sign||g.sign,{bold:true,color:TONE[r.kind]});y=first;
    write(r.text,{x:P+40,width:W-2*P-40-(hasBar?300:0)});if(r.note)write(r.note,{x:P+40,width:W-2*P-40-(hasBar?300:0),size:21,color:SOFT});
    y+=8;const middle=(start+y)/2,end=y;
    if(hasBar){box(W-P-280,middle-6,170,12,6,LINE);if(r.part)box(W-P-280,middle-6,Math.max(12,170*r.part),12,6,tone)}
    if(r.side)steps.push(()=>{c.font=font(24,true);c.fillStyle=INK;c.textAlign='right';c.fillText(r.side,W-P,middle+9);c.textAlign='left'});
    steps.push(()=>{c.fillStyle=LINE;c.fillRect(P,end,W-2*P,1.5)});
   }
  }
  if(s.note){y+=8;write(s.note,{size:21,color:SOFT})}
  y+=26;
 }
 for(const text of map.notes){write(text,{size:20,color:SOFT});y+=4}
 const canvas=c.canvas;canvas.width=W;canvas.height=Math.ceil(y+P-20);c.fillStyle='#fff';c.fillRect(0,0,W,canvas.height);
 for(const step of steps)step();
 return new Promise((done,fail)=>canvas.toBlob(blob=>blob?done(new File([blob],'Карта прогресу, '+map.name.replace(/[\\/:*?"<>|]+/g,' ').trim()+'.png',{type:'image/png'})):fail(Error('Не вдалося створити картинку.')),'image/png'));
}
root.mbProgressMap=Object.freeze({build,collect,view,picture,CSS});
})(typeof window==='object'?window:globalThis);
