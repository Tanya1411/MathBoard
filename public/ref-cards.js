/* Reference cards: ready formulas that stand on the board beside the solution.
   A card on the board keeps only its id; the text is here, so that a lesson file stays small.
   Do not rename or remove an id: saved lessons refer to it. */
(function(root){
'use strict';
const NAME='#1d4ed8',RULE='#15803d',WARN='#b91c1c',INK='#0f172a',LINE='#cbd5e1';
const SANS='px "Segoe UI",system-ui,sans-serif',PAD=16,HEAD=38;

// A row is a name and a formula; a third item tells apart two formulas with the same left side (see flash-cards.js).
// In formulas: a^2 or a^{m+n} is a power, {a|b} a fraction, [a] tall brackets.
const cards=[
{id:'short-multiplication',title:'Формули скороченого множення',size:23,rows:[
 ['Квадрат суми','(a+b)^2=a^2+2ab+b^2'],
 ['Квадрат різниці','(a−b)^2=a^2−2ab+b^2'],
 ['Різниця квадратів','a^2−b^2=(a−b)(a+b)'],
 ['Сума кубів','a^3+b^3=(a+b)(a^2−ab+b^2)'],
 ['Різниця кубів','a^3−b^3=(a−b)(a^2+ab+b^2)'],
 ['Куб суми','(a+b)^3=a^3+3a^2b+3ab^2+b^3'],
 ['Куб різниці','(a−b)^3=a^3−3a^2b+3ab^2−b^3']],
 warn:'(a+b)^2≠a^2+b^2'},
{id:'powers',title:'Властивості степенів',size:23,columns:2,rows:[
 ['Множення','a^m · a^n=a^{m+n}'],
 ['Ділення, a ≠ 0','a^m:a^n=a^{m−n}'],
 ['Степінь степеня','(a^m)^n=a^{mn}'],
 ['Степінь добутку','(ab)^n=a^nb^n'],
 ['Степінь дробу, b ≠ 0','[{a|b}]^n={a^n|b^n}'],
 ['Від’ємний показник, a ≠ 0','a^{−n}={1|a^n}'],
 ['Нульовий показник, a ≠ 0','a^0=1'],
 ['Перший показник','a^1=a']],
 warn:'a^m+a^n≠a^{m+n}'},
{id:'fractions',title:'Дії з дробами',size:23,columns:2,rows:[
 ['Скорочення','{ac|bc}={a|b}'],
 ['Зміна знака','{a|−b}=−{a|b}'],
 ['Додавання','{a|c}+{b|c}={a+b|c}'],
 ['Віднімання','{a|c}−{b|c}={a−b|c}'],
 ['Різні знаменники','{a|b}+{c|d}={ad+bc|bd}'],
 ['Множення','{a|b} · {c|d}={ac|bd}'],
 ['Ділення','{a|b}:{c|d}={ad|bc}'],
 ['Дріб у степені','[{a|b}]^n={a^n|b^n}']],
 warn:'{a+c|b+c}≠{a|b}',note:'Знаменники й дільник не дорівнюють нулю'},
{id:'roots',title:'Властивості квадратних коренів',size:23,columns:2,rows:[
 ['Корінь у квадраті, a ≥ 0','(√a)^2=a'],
 ['Корінь із квадрата, a будь-яке','√(a^2)=|a|'],
 ['Корінь із добутку, a ≥ 0, b ≥ 0','√(ab)=√a · √b'],
 ['Корінь із дробу, a ≥ 0, b > 0','√{a|b}={√a|√b}'],
 ['Винесення множника, a ≥ 0, b ≥ 0','√(a^2b)=a√b'],
 ['Подібні доданки, c ≥ 0','a√c+b√c=(a+b)√c'],
 ['Корінь у знаменнику, b > 0','{a|√b}={a√b|b}'],
 ['Різниця квадратів, a ≥ 0, b ≥ 0','(√a−√b)(√a+√b)=a−b']],
 warn:'√(a+b)≠√a+√b'},
{id:'quadratics',title:'Квадратні рівняння ax² + bx + c = 0',size:23,columns:2,rows:[
 ['Дискримінант','D=b^2−4ac'],
 ['Немає числа c','ax^2+bx=x(ax+b)'],
 ['Два корені, D > 0','x={−b±√D|2a}'],
 ['Один корінь, D = 0','x=−{b|2a}','x, D=0'],
 ['Теорема Вієта, сума, a = 1','x₁+x₂=−b'],
 ['Теорема Вієта, добуток, a = 1','x₁ · x₂=c'],
 ['Розклад на множники','ax^2+bx+c=a(x−x₁)(x−x₂)'],
 ['Рівняння за його коренями','(x−x₁)(x−x₂)=x^2−(x₁+x₂)x+x₁x₂']],
 warn:'x₁+x₂≠b',note:'Якщо D < 0, коренів немає. Якщо a ≠ 1, перед теоремою Вієта поділіть рівняння на a'},
{id:'trig-values',title:'Значення тригонометричних функцій',size:19,table:[
 ['α','0°','30°','45°','60°','90°','180°','270°','360°'],
 ['рад','0','{π|6}','{π|4}','{π|3}','{π|2}','π','{3π|2}','2π'],
 ['sin','0','{1|2}','{√2|2}','{√3|2}','1','0','−1','0'],
 ['cos','1','{√3|2}','{√2|2}','{1|2}','0','−1','0','1'],
 ['tg','0','{√3|3}','1','√3','—','0','—','0'],
 ['ctg','—','√3','1','{√3|3}','0','—','0','—']],
 note:'Риска означає, що значення не існує'}
];
const find=id=>cards.find(card=>card.id===id)||null;

// Text of a formula → the tree that the board's own formula painter understands.
function parse(text){
 const s=[...text];let i=0;
 const until=end=>{const out=[];while(i<s.length&&!end.includes(s[i]))out.push(...node(out));return out};
 function node(before){
  const first=!before.length,v=s[i++];
  if(v==='{'){const top=until('|');i++;const low=until('}');i++;return [{t:'f',s:[top,low]}]}
  if(v==='['){const inside=until(']');i++;return [{t:'pa',s:[inside]}]}
  // A minus sign with nothing before it belongs to the number: the figure dash gets no operator spaces.
  if(v==='−'&&first)return [{t:'c',v:'‒'}];
  if(v==='^'){
   const base=before.pop();let power;
   if(s[i]==='{'){i++;power=until('}');i++}else power=[{t:'c',v:s[i++]}];
   return base.t==='pa'?[base,{t:'up',s:[power]}]:[{t:'pw',s:[[base],power]}];
  }
  if(v==='√'){
   // √49, √a, √{a|b} or √(x+1): a number, a letter, a fraction or what is in the brackets.
   if(s[i]==='{'){i++;const top=until('|');i++;const low=until('}');i++;return [{t:'r',s:[[{t:'f',s:[top,low]}]]}]}
   let end=i+1;
   if(s[i]==='('){for(let depth=1;depth&&end<s.length;end++)depth+=s[end]==='('?1:s[end]===')'?-1:0;const inside=s.slice(i+1,end-1).join('');i=end;return [{t:'r',s:[parse(inside)]}]}
   if(/\d/.test(s[i]))while(/\d/.test(s[end])||s[end]===','&&/\d/.test(s[end+1]))end++;
   const inside=s.slice(i,end).map(v=>({t:'c',v}));i=end;return [{t:'r',s:[inside]}];
  }
  return [{t:'c',v}];
 }
 return until('');
}

// A power of tall brackets (node `up`) stands at their top, which the board's painter does not do.
function pieces(c,tree,f,formula){
 const out=[];let x=0,a=0,d=0,tall=0;
 for(const n of tree){
  const up=n.t==='up',part=up?n.s[0]:[n],g=up?f*.62:f,m=formula.measure(c,part,g),lift=up?tall-g*.4:0;
  out.push({part,x,f:g,lift});x+=m.w;a=Math.max(a,m.a+lift);d=Math.max(d,m.d-lift);tall=m.a;
 }
 return {w:x,a,d,out};
}
const paint=(c,plan,x,base,f,formula)=>{for(const q of plan.out)formula.paint(c,q.part,x+q.x,base-q.lift,q.f)};
const layouts=new Map();
function layout(c,card,formula){
 if(layouts.has(card.id))return layouts.get(card.id);
 const size=card.size,parts=[],put=(m,x,base,color,f=size)=>parts.push({pieces:m.out,x,base,color,f});
 const words=(text,x,base,color,font,align='left')=>parts.push({text,x,base,color,font,align});
 c.save();c.font='bold 17'+SANS;let w=c.measureText(card.title).width+2*PAD,y=HEAD+10;
 if(card.table){
  const cells=card.table.map(row=>row.slice(1).map(v=>{const m=pieces(c,parse(v),size,formula);return {m}}));
  const first=44,step=Math.max(...cells.flat().map(v=>v.m.w))+20;
  w=Math.max(w,first+step*cells[0].length+2*PAD);
  const lines=[];
  card.table.forEach((row,r)=>{
   const a=Math.max(...cells[r].map(v=>v.m.a)),d=Math.max(...cells[r].map(v=>v.m.d)),h=a+d+12,base=y+6+a;
   words(row[0],PAD,base,NAME,'bold 16'+SANS);
   cells[r].forEach((v,i)=>put(v.m,PAD+first+step*(i+.5)-v.m.w/2,base,r<2?INK:RULE));
   y+=h;lines.push(y);
  });
  lines.pop();parts.push({lines});
 }else{
  const n=card.columns||1,rows=card.rows.map(([name,text])=>{
   const m=pieces(c,parse(text),size,formula);c.font='600 13'+SANS;
   return {name,m,w:Math.max(m.w,c.measureText(name).width)};
  });
  const wide=Array.from({length:n},(_,k)=>Math.max(...rows.filter((_,i)=>i%n===k).map(r=>r.w))),gap=30;
  w=Math.max(w,wide.reduce((s,v)=>s+v,0)+gap*(n-1)+2*PAD);
  for(let i=0;i<rows.length;i+=n){
   const line=rows.slice(i,i+n),a=Math.max(...line.map(r=>r.m.a)),d=Math.max(...line.map(r=>r.m.d));
   line.forEach((r,k)=>{const x=PAD+wide.slice(0,k).reduce((s,v)=>s+v+gap,0);words(r.name,x,y+12,NAME,'600 13'+SANS);put(r.m,x,y+18+a,RULE)});
   y+=18+a+d+9;
  }
 }
 if(card.warn){
  const m=pieces(c,parse(card.warn),size-3,formula),x=PAD+66;
  words('Увага!',PAD,y+4+m.a,WARN,'bold 15'+SANS);put(m,x,y+4+m.a,WARN,size-3);
  w=Math.max(w,x+m.w+PAD);y+=8+m.a+m.d;
 }
 if(card.note){words(card.note,PAD,y+18,'#475569','13'+SANS);y+=26}
 c.restore();
 const made={w:Math.ceil(w),h:Math.ceil(y+8),parts};layouts.set(card.id,made);return made;
}
function size(c,id,formula){const card=find(id);if(!card)return null;const {w,h}=layout(c,card,formula);return {w,h}}

// The card fills its box: the contents keep their shape and stand in the middle.
function draw(c,id,x,y,w,h,formula){
 const card=find(id),plan=card&&layout(c,card,formula);
 c.save();c.setLineDash([]);c.textBaseline='alphabetic';
 const k=plan?Math.min(w/plan.w,h/plan.h):1,r=Math.min(12*k,w/4,h/4);
 c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle='#ffffff';c.fill();c.clip();
 if(plan){
  c.fillStyle='#e0ecff';c.fillRect(x,y,w,(h-plan.h*k)/2+HEAD*k);
  c.translate(x+(w-plan.w*k)/2,y+(h-plan.h*k)/2);c.scale(k,k);
  c.fillStyle=NAME;c.font='bold 17'+SANS;c.textAlign='left';c.fillText(card.title,PAD,25);
  for(const p of plan.parts){
   if(p.lines){c.strokeStyle='#e2e8f0';c.lineWidth=1;c.beginPath();for(const v of p.lines){c.moveTo(PAD,v);c.lineTo(plan.w-PAD,v)}c.stroke();continue}
   c.fillStyle=c.strokeStyle=p.color;
   if(p.pieces){c.lineWidth=Math.max(1.3,p.f/16);for(const q of p.pieces)formula.paint(c,q.part,p.x+q.x,p.base-q.lift,q.f)}
   else{c.font=p.font;c.textAlign=p.align;c.fillText(p.text,p.x,p.base)}
   c.textAlign='left';
  }
 }else{c.fillStyle='#475569';c.font='14'+SANS;c.textAlign='center';c.fillText('Оновіть сторінку, щоб побачити картку',x+w/2,y+h/2,w-16)}
 c.restore();
 c.save();c.setLineDash([]);c.strokeStyle=LINE;c.lineWidth=1.4;c.beginPath();c.roundRect(x,y,w,h,r);c.stroke();c.restore();
}

/* Window with the cards */
let dialog=null;
function build(){
 const style=document.createElement('style');style.textContent=`
#mb-ref-cards{width:min(760px,94vw);max-height:88dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif}
#mb-ref-cards::backdrop{background:#0006}
#mb-ref-cards header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
#mb-ref-cards h2{margin:0;font-size:18px}
#mb-ref-cards header button{width:40px;height:40px;padding:0;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}
#mb-ref-cards .mbrc-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:10px}
#mb-ref-cards .mbrc-list button{display:grid;grid-template-rows:auto 1fr;gap:8px;padding:10px;height:auto;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:600 14px/1.3 system-ui,sans-serif;text-align:left;cursor:pointer}
#mb-ref-cards .mbrc-list button:is(:hover,:focus-visible){border-color:var(--accent)}
#mb-ref-cards :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
#mb-ref-cards canvas{display:block;width:100%;height:190px;border-radius:8px;background:#f1f5f9}`;
 document.head.append(style);
 dialog=document.createElement('dialog');dialog.id='mb-ref-cards';dialog.setAttribute('aria-label','Довідкові картки');
 dialog.innerHTML='<header><h2>Довідкові картки</h2><button type="button" aria-label="Закрити">×</button></header><div class="mbrc-list"></div>';
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 const list=dialog.querySelector('.mbrc-list');
 for(const [id,title] of [...cards.map(card=>[card.id,card.title]),['','Тригонометричне коло']]){
  const button=document.createElement('button'),view=document.createElement('canvas');
  button.type='button';button.dataset.card=id||'trig-circle';button.append(title,view);view.setAttribute('aria-hidden','true');
  button.onclick=()=>{dialog.close();if(id)root.mb19.addRefCard(id);else root.mb19.addTrigCircle()};
  list.append(button);
 }
 document.body.append(dialog);
}
function open(){
 if(root.mbPupil||document.querySelector('dialog[open]'))return;
 if(!dialog)build();
 dialog.showModal();
 for(const button of dialog.querySelectorAll('[data-card]')){
  const view=button.querySelector('canvas'),w=view.clientWidth,h=view.clientHeight,k=Math.min(3,Math.max(2,root.devicePixelRatio||1));
  view.width=w*k;view.height=h*k;const c=view.getContext('2d');c.scale(k,k);root.mb19.previewRefCard(c,button.dataset.card,w,h);
 }
}
const api={cards,find,parse,pieces,paint,size,draw,open};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbRefCards=api;
})(typeof window==='object'?window:globalThis);
