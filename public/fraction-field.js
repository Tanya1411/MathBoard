// Fractions with a bar: drawn in a text and typed in an answer. The value stays a line such as (x+1)/2, so checking and saved work do not change.
(()=>{'use strict';
const checker=window.mbTaskCheck;if(!checker?.fractions)return;
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children);return el};
const css=`
.mbf-frac,.mbf-group{display:inline-flex;align-items:center;vertical-align:middle;white-space:pre}
.mbf-frac{flex-direction:column;margin:0 2px}
.mbf-frac>span{display:flex;align-items:center;padding:0 4px;line-height:1.25}
.mbf-frac>span+span{border-top:1.5px solid;align-self:stretch;justify-content:center}
.mbf-field{display:inline-flex;align-items:center;box-sizing:border-box;max-width:100%;overflow-x:auto;scrollbar-width:none;cursor:text}
.mbf-field .mbf-part{display:inline-flex;flex-direction:column;align-items:center;flex:none;margin:3px 1px}
.mbf-field .mbf-part::before{content:'';order:1;align-self:stretch;border-top:1.5px solid;margin:1px 0}
.mbf-field .mbf-part input+input{order:2}
html .mbf-field.mbf-field input{flex:none;min-width:0;min-height:0;height:26px;margin:0;padding:0 3px;border:0;border-radius:4px;background:none;color:inherit;box-sizing:border-box;box-shadow:none}
html .mbf-field.mbf-field .mbf-part input{text-align:center;height:24px}
html .mbf-field.mbf-field .mbf-part input:placeholder-shown{background:#8aa0c840}
html .mbf-field.mbf-field.mbf-plain input{flex:1;width:100%;height:100%;padding:inherit}
.mbf-field input:focus{outline:none}
.mbf-field .mbf-part input:focus{background:#8aa0c840}`;
document.head.append($('style',{textContent:css}));

// The parts of a text for showing. `plain` keeps the signs as the author wrote them.
const UP={'−':'⁻',n:'ⁿ',x:'ˣ'},nice=v=>v.replace(/-/g,'−').replace(/\*/g,'·').replace(/\^\(?(−?[\da-z]+)\)?/g,(m,p)=>{const up=[...p].map(c=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[c]||UP[c]);return up.every(Boolean)?up.join(''):m});
const nodes=(list,plain)=>list.map(v=>typeof v==='string'?plain?v:nice(v):v.p?$('span',{className:'mbf-group'},'(',...nodes(v.p,plain),')')
 :$('span',{className:'mbf-frac'},$('span',{},...nodes(v.n,plain)),$('span',{},...nodes(v.d,plain))));
const draw=(text,plain=true)=>{
 const list=checker.fractions(String(text));if(list.every(v=>typeof v==='string'))return [plain?String(text):nice(String(text))];
 // A screen reader gets the line itself, not two loose numbers.
 const seen=$('span',{},...nodes(list,plain));seen.setAttribute('role','img');seen.setAttribute('aria-label',String(text));return [seen];
};

// Text ⇄ parts: strings and {n,d}, a string first, last and between fractions.
const raw=list=>list.map(v=>typeof v==='string'?v:v.p?'('+raw(v.p)+')':'('+raw(v.n)+')/('+raw(v.d)+')').join('');
function split(text){
 const out=[''],add=list=>{for(const v of list){if(typeof v==='string')out[out.length-1]+=v;else if(v.p){out[out.length-1]+='(';add(v.p);out[out.length-1]+=')'}else out.push({n:raw(v.n),d:raw(v.d)},'')}};
 add(checker.fractions(text));return out.map((v,i)=>typeof v==='string'&&i?v.replace(/^\*/,'·'):v);
}
const ONE=/^(?:\d+(?:[.,]\d+)?|[a-zа-яіїєґπ])$/i,PRODUCT=/^[\dA-Za-zα-ωπ√²³⁰¹⁴⁵⁶⁷⁸⁹.,]+$/,ENDS=/[\dA-Za-zα-ωπ°²³⁰¹⁴⁵⁶⁷⁸⁹)]\s*$|(?<![а-яіїєґ])[аху]\s*$/i,BEGINS=/^\s*(?:[\dA-Za-zα-ωπ√(]|[аху](?![а-яіїєґ]))/i;
function join(parts){
 let out='';
 parts.forEach((v,i)=>{
  if(typeof v==='string'){
   if(!i){out=v;return}
   const last=parts[i-1],start=out.length-last.line.length;
   if(/^\s*(?:\^|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿˣ])/.test(v))out=out.slice(0,start)+'('+last.line+')'+v.trimStart(); // (1/2)²
   else out+=(BEGINS.test(v)?'·'+v.trimStart():/^[а-яіїєґ]/i.test(v)?' '+v:v);
   return;
  }
  const n=v.n.trim(),d=v.d.trim(),minus=/^[-−–]/.test(n),free=/(?:^|[=;([,<>≤≥∪])\s*$/.test(out);
  const top=PRODUCT.test(minus&&free?n.slice(1):n)?n:'('+n+')',low=ONE.test(d)?d:'('+d+')';
  // 2 and 1/2 is a mixed number; after a letter or a bracket it is a product.
  if(/(?:^|[=;(\s])[-−–]?\d+\s*$/.test(out)&&/^\d+$/.test(n)&&/^\d+$/.test(d))out=out.trimEnd()+' ';
  else if(ENDS.test(out))out=out.trimEnd()+'·';
  v.line=top+'/'+low;out+=v.line;
 });
 return out;
}
// The number, letter, product or bracket right before the slash becomes the numerator.
function before(text){
 let k=text.length;
 while(k){
  if(text[k-1]===')'){let depth=0,j=k;while(j--){if(text[j]===')')depth++;else if(text[j]==='('&&!--depth)break}if(j<0)break;k=j;continue}
  if(text[k-1]==='|'&&text.slice(0,k).split('|').length%2){const j=text.lastIndexOf('|',k-2);if(j<0||j===k-2)break;k=j;continue} // |x|
  if(/[\dA-Za-zА-Яа-яІіЇїЄєҐґα-ωπ√∛°²³⁰¹⁴⁵⁶⁷⁸⁹⁻ⁿˣ₀-₉^.,]/.test(text[k-1])){k--;continue}
  break;
 }
 while(k<text.length&&/[.,]/.test(text[k]))k++;
 return k;
}
const bare=s=>{if(s[0]!=='('||!s.endsWith(')'))return s;let depth=0;for(let i=0;i<s.length;i++){if(s[i]==='(')depth++;else if(s[i]===')'&&!--depth)return i===s.length-1?s.slice(1,-1):s}return s};
const slashes=s=>s.split('/').length;
let ruler;
function widthOf(el,text){ruler||=document.createElement('canvas').getContext('2d');ruler.font=getComputedStyle(el).font;return Math.ceil(ruler.measureText(text).width)}

// An answer field. It behaves as one input: value, readOnly, disabled, focus() and bubbling input events.
function field({label='Відповідь',placeholder='Відповідь',maxLength=120,value=''}={}){
 const root=$('span',{className:'mbf-field'});let parts=[],inputs=[],last=null,readOnly=false,disabled=false,good='',source=null;
 const fresh=()=>parts.map(v=>typeof v==='string'?v:{n:v.n,d:v.d});
 const size=()=>{for(const {el,part} of inputs){if(parts.length===1){el.style.width='';continue}el.style.width=Math.max(widthOf(el,el.value)+8,part?26:12)+'px'}};
 const make=(i,part)=>{
  const el=$('input',{type:'text',autocomplete:'off',spellcheck:false,readOnly,disabled,maxLength,value:part?parts[i][part]:parts[i]});
  el.setAttribute('autocapitalize','off');
  el.setAttribute('aria-label',part==='n'?'Чисельник':part==='d'?'Знаменник':i?'Після дробу':label);
  if(part)el.placeholder=' ';else if(parts.length===1)el.placeholder=placeholder;
  inputs.push({el,i,part});return el;
 };
 function paint(focus){
  inputs=[];root.classList.toggle('mbf-plain',parts.length===1);
  root.replaceChildren(...parts.map((v,i)=>typeof v==='string'?make(i,''):$('span',{className:'mbf-part'},make(i,'n'),make(i,'d'))));
  size();if(focus)to(...focus);
 }
 function to(i,part,at){const x=inputs.find(x=>x.i===i&&x.part===part);if(!x)return;x.el.focus({preventScroll:true});const k=at==='end'||at===undefined?x.el.value.length:at;x.el.setSelectionRange(k,k);x.el.scrollIntoView({block:'nearest',inline:'nearest'})}
 const text=()=>join(fresh());
 const tell=()=>{source=null;root.dispatchEvent(new Event('input',{bubbles:true}))};
 // Several places of one string become a fraction with the text around it.
 function put(i,left,frac,right,part){parts.splice(i,1,left,frac,right);paint([i+1,part])}
 root.addEventListener('input',e=>{
  if(e.target===root)return;e.stopPropagation();
  const x=inputs.find(x=>x.el===e.target);if(!x)return;const {el,i,part}=x,was=part?parts[i][part]:parts[i];let v=el.value;
  const caret=el.selectionStart??v.length,typed=slashes(v)===slashes(was)+1&&v[caret-1]==='/';
  if(part){
   if(typed){ // A second slash only moves on to the denominator.
    v=v.slice(0,caret-1)+v.slice(caret);el.value=v;parts[i][part]=v;size();
    const k=part==='d'&&caret===v.length+1?before(v):0,sign=/\s*[-−–+·*]\s*$/.exec(v.slice(0,k));
    if(sign?.index&&k<v.length){ // x/2+1/ is the next fraction: the first one ends before the sign.
     parts[i].d=v.slice(0,sign.index);parts.splice(i+1,1,sign[0],{n:bare(v.slice(k)),d:''},parts[i+1]);paint([i+2,'d']);
    }else if(part==='n')to(i,'d');else el.setSelectionRange(caret-1,caret-1);
   }else if(part==='d'&&was&&caret===v.length&&v.length===was.length+1&&/[=<>≤≥≠;]/.test(v.at(-1))){ // No such sign stands below a bar: the line goes on.
    el.value=was;parts[i+1]=v.at(-1)+parts[i+1];inputs.find(x=>x.i===i+1).el.value=parts[i+1];to(i+1,'',1);
   }else parts[i][part]=v;
  }else if(typed){
   const left=v.slice(0,caret-1),k=before(left.trimEnd()),top=left.slice(k).trim();
   if(/[а-яіїєґ]{2}|^[гм]$/i.test(top))parts[i]=v; // км/год
   else put(i,left.slice(0,k),{n:bare(top),d:''},v.slice(caret),top?'d':'n');
  }else if(slashes(v)>slashes(was)&&split(v).length>1){const list=split(v);parts.splice(i,1,...list);paint([i+list.length-1,''])}
  else parts[i]=v;
  if(text().length>maxLength){api.value=good;to(parts.length-1,'')}else good=text();
  size();tell();
 });
 root.addEventListener('keydown',e=>{
  const x=inputs.find(x=>x.el===e.target);if(!x||readOnly||disabled||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  const {el,i,part}=x,a=el.selectionStart,start=a===0&&el.selectionEnd===0,end=a===el.value.length,go=(...where)=>{e.preventDefault();to(...where)};
  if(e.key==='ArrowRight'&&end){if(part==='n')go(i,'d',0);else if(part==='d')go(i+1,'',0);else if(i<parts.length-1)go(i+1,'n',0)}
  else if(e.key==='ArrowLeft'&&start){if(part==='d')go(i,'n');else if(part==='n')go(i-1,'');else if(i)go(i-1,'d')}
  else if(e.key==='ArrowDown'&&part==='n')go(i,'d');
  else if(e.key==='ArrowUp'&&part==='d')go(i,'n');
  else if(e.key==='Backspace'&&start){
   if(!part){if(i)go(i-1,'d');return}
   const {n,d}=parts[i];
   if(n&&d){go(...(part==='d'?[i,'n']:[i-1,'']));return}
   // A fraction with an empty half falls apart into plain text.
   e.preventDefault();const left=parts[i-1]+n;parts.splice(i-1,3,left+d+parts[i+1]);paint([i-1,'',left.length]);good=text();tell();
  }
 });
 root.addEventListener('focusin',e=>{if(e.target!==root)last=e.target});
 root.addEventListener('pointerdown',e=>{if(e.target===root&&!disabled){e.preventDefault();to(parts.length-1,'')}});
 const each=(name,v)=>{for(const {el} of inputs)el[name]=v};
 // Where the person writes now, or the end of the answer.
 const here=()=>inputs.find(x=>x.el===last&&last.isConnected)||inputs.at(-1);
 const api={
  root,
  get value(){return source!==null?source:parts.some(v=>typeof v!=='string'&&!v.n.trim()&&!v.d.trim())&&parts.length===3&&!(parts[0]+parts[2]).trim()?'':text()},
  set value(v){v=String(v??'');if(parts.length&&v===api.value)return;parts=split(v);good=source=v;paint()}, // An untouched answer stays as it was saved.
  // A numerator or a denominator is still empty.
  get unfinished(){return api.value!==''&&parts.some(v=>typeof v!=='string'&&(!v.n.trim()||!v.d.trim()))},
  get focused(){return root.contains(document.activeElement)},
  get readOnly(){return readOnly},set readOnly(v){if(v!==readOnly){readOnly=v;each('readOnly',v)}},
  get disabled(){return disabled},set disabled(v){disabled=v;each('disabled',v)},
  set label(v){if(v===label)return;label=v;inputs[0].el.setAttribute('aria-label',v)},
  set placeholder(v){placeholder=v;if(parts.length===1)inputs[0].el.placeholder=v},
  focus(){to(...(inputs.length>1?[parts.length-1,'']:[0,'']))},
  blur(){if(api.focused)document.activeElement.blur()},
  // With `after`, such as a bracket, the two signs stand around the chosen text, or the caret stands between them.
  insert(sign,after=''){
   if(readOnly||disabled)return;const {el}=here();if(document.activeElement!==el)el.focus({preventScroll:true});
   const a=el.selectionStart,chosen=el.value.slice(a,el.selectionEnd);
   el.setRangeText(after?sign+chosen+after:sign,a,el.selectionEnd,'end');
   if(after&&!chosen)el.setSelectionRange(a+sign.length,a+sign.length);
   el.dispatchEvent(new Event('input',{bubbles:true}));
  },
  // On to the next brackets or the next part of the line.
  next(){
   const {el,i,part}=here(),at=el.value.indexOf('(',el.selectionEnd);
   if(at>=0){el.focus({preventScroll:true});el.setSelectionRange(at+1,at+1)}
   else if(part==='n')to(i,'d');else if(part==='d')to(i+1,'',0);else if(el.selectionEnd<el.value.length||i===parts.length-1)to(i,'');else to(i+1,'n');
  },
  // The button «дріб»: a new fraction here; inside a fraction it goes on to the next place.
  fraction(){
   if(readOnly||disabled)return;const {el,i,part}=here();
   if(part==='n')return to(i,'d');if(part==='d')return to(i+1,'',0);
   const v=el.value,a=el.selectionStart??v.length,b=el.selectionEnd??a,top=v.slice(a,b);
   put(i,v.slice(0,a),{n:top.trim(),d:''},v.slice(b),top.trim()?'d':'n');good=text();tell();
  }
 };
 api.value=value;return api;
}
const button=target=>{
 const b=$('button',{type:'button',className:'mbf-button',title:'Дріб',innerHTML:'<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 12h16M9 3.500h6v5H9zM9 15.500h6v5H9z"/></svg>'});
 b.setAttribute('aria-label','Дріб');b.onpointerdown=e=>e.preventDefault();b.onclick=()=>target().fraction();return b; // The phone keyboard stays open.
};

/* ---------- Everything else that is shown ---------- */
// Any text on a page and any line painted on a canvas gets its fractions over a bar here, in one place,
// so that a new window does not have to think about it. The tags are our own: styles for `span` do not reach them.
document.head.append($('style',{textContent:`
mb-line{display:inline;white-space:inherit}
mb-frac{display:inline-flex;flex-direction:column;align-items:stretch;vertical-align:middle;position:relative;margin:0 2px;line-height:1.2;text-align:center;white-space:pre;font-size:.92em}
mb-n,mb-d{display:block;padding:0 3px}mb-d{border-top:1.5px solid}
mb-slash{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
mb-line *{pointer-events:none}`}));
const has=list=>list.some(v=>typeof v!=='string');
// The slash and the brackets stay in the text, unseen: what is read from the page or copied does not change.
const unseen=v=>v?[$('mb-slash',{},v)]:[];
const half=(tag,raw,list)=>{const cut=bare(raw)!==raw;return [...unseen(cut&&'('),$(tag,{},...bars(list)),...unseen(cut&&')')]};
const bars=list=>list.flatMap(v=>{
 if(typeof v==='string')return [v];if(v.p)return ['(',...bars(v.p),')'];
 const el=$('mb-frac',{},...half('mb-n',v.parts[0],v.n),...unseen(v.parts[1]),...half('mb-d',v.parts[2],v.d));
 el.setAttribute('role','img');el.setAttribute('aria-label',v.parts.join(''));return [el];
});
const LEAVE='script,style,textarea,select,code,pre,[contenteditable]:not([contenteditable=false]),.mbf-frac,.mbf-group,mb-line,.textLayer,[data-counter]';
// A label of an SVG picture: the halves are moved by tspans, and the longer one carries the bar.
const SVG='http://www.w3.org/2000/svg';
function inPicture(el){
 if(el.localName!=='text'||el.childElementCount||el.closest(LEAVE))return;
 const list=checker.inText(el.textContent);if(!list.some(v=>v.n&&[...v.n,...v.d].every(x=>typeof x==='string')))return;
 const size=parseFloat(getComputedStyle(el).fontSize)||16,parts=[];let dx=0,dy=0;
 const put=(text,x,y,more={})=>{const t=document.createElementNS(SVG,'tspan');for(const [k,v] of Object.entries({dx:dx+x,dy:dy+y,...more}))t.setAttribute(k,v);t.textContent=text;dx=dy=0;parts.push(t)};
 for(const v of list){
  if(!v.n){put(v.p?'('+v.p.map(x=>typeof x==='string'?x:x.parts.join('')).join('')+')':v,0,0);continue}
  const top=v.n.join(''),low=v.d.join(''),a=widthOf(el,top),b=widthOf(el,low),w=Math.max(a,b),up=size*.5;
  put(top,(w-a)/2,-up,a>=b?{'text-decoration':'underline'}:{});put('/',0,0,{'font-size':0});
  put(low,-(a+b)/2,up*2.1,b>a?{'text-decoration':'overline'}:{});dx=(w-b)/2;dy=-up*1.1;
 }
 el.replaceChildren(...parts);
}
function typeset(root){
 const found=[];
 if(root.nodeType===3)found.push(root);
 else if(root.nodeType===1&&!root.matches(LEAVE)){
  const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,n=>n.nodeType===3?n.data.includes('/')?1:3:n.matches(LEAVE)?2:3);
  while(walk.nextNode())found.push(walk.currentNode);
 }
 for(const node of found){
  if(node.parentElement?.namespaceURI===SVG){inPicture(node.parentElement);continue}
  if(!node.data.includes('/')||!node.parentElement||node.parentElement.closest(LEAVE))continue;
  const list=checker.inText(node.data);if(has(list))node.replaceWith($('mb-line',{},...bars(list)));
 }
}
const watch=new MutationObserver(changes=>{
 for(const m of changes){if(m.type==='characterData')typeset(m.target);else for(const n of m.addedNodes)if(n.isConnected)typeset(n)}
 watch.takeRecords(); // Our own changes.
});
watch.observe(document.body,{childList:true,characterData:true,subtree:true});typeset(document.body);

// A canvas: fillText and strokeText draw the same line with bars, from the same point and with the same alignment.
const SMALL=.8,canvas=CanvasRenderingContext2D.prototype;
for(const name of ['fillText','strokeText']){
 const plain=canvas[name],rect=name==='fillText'?'fillRect':'strokeRect';
 canvas[name]=function(text,x,y,...most){
  const list=typeof text==='string'&&text.includes('/')?checker.inText(text):null;
  const px=list&&has(list)&&/([\d.]+)px/.exec(this.font);if(!px)return plain.call(this,text,x,y,...most);
  const c=this,font=c.font,size=Number(px[1]),at=f=>{c.font=font.replace(px[0],f+'px')};
  const width=(list,f)=>list.reduce((w,v)=>{
   if(typeof v==='string'){at(f);return w+c.measureText(v).width}
   if(v.p){at(f);return w+c.measureText('()').width+width(v.p,f)}
   return w+Math.max(width(v.n,f*SMALL),width(v.d,f*SMALL))+f*.4;
  },0);
  // How far a line goes above and below its base.
  const reach=(list,f)=>list.reduce(([a,d],v)=>{
   if(typeof v==='string')return [a,d];if(v.p){const p=reach(v.p,f);return [Math.max(a,p[0]),Math.max(d,p[1])]}
   const n=reach(v.n,f*SMALL),q=reach(v.d,f*SMALL);return [Math.max(a,f*.4+n[0]+n[1]),Math.max(d,q[0]+q[1]-f*.2)];
  },[f*.74,f*.2]);
  const paint=(list,x,base,f)=>{for(const v of list){
   if(typeof v==='string'){at(f);plain.call(c,v,x,base);x+=c.measureText(v).width;continue}
   if(v.p){for(const part of ['(',v.p,')'])if(part===v.p){paint(part,x,base,f);x+=width(part,f)}else{at(f);plain.call(c,part,x,base);x+=c.measureText(part).width}continue}
   const w=width([v],f),g=f*SMALL,line=base-f*.3,thick=Math.max(1,f/15);
   paint(v.n,x+(w-width(v.n,g))/2,line-f*.1-reach(v.n,g)[1],g);paint(v.d,x+(w-width(v.d,g))/2,line+f*.1+reach(v.d,g)[0],g);
   c[rect](x+f*.08,line-thick/2,w-f*.16,thick);x+=w;
  }};
  c.save();
  const now=c.measureText('0').actualBoundingBoxAscent,side=c.textAlign,rtl=c.direction==='rtl';
  c.textAlign='left';c.textBaseline='alphabetic';
  const base=c.measureText('0').actualBoundingBoxAscent-now,w=width(list,size),k=most[0]>0&&w>most[0]?most[0]/w:1;
  c.translate(x,y);c.scale(k,k);
  paint(list,side==='center'?-w/2:side==='right'||side===(rtl?'start':'end')?-w:0,base,size);
  c.restore();
 };
}
window.mbFractions={draw,field,button};
})();
