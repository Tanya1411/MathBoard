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
    if(part==='n')to(i,'d');else el.setSelectionRange(caret-1,caret-1);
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
  focus(){to(...(inputs.length>1?[parts.length-1,'']:[0,'']))},
  blur(){if(api.focused)document.activeElement.blur()},
  insert(sign){
   if(readOnly||disabled)return;const {el,i,part}=here();if(document.activeElement!==el)el.focus({preventScroll:true});
   el.setRangeText(sign,el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new Event('input',{bubbles:true}));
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
window.mbFractions={draw,field,button};
})();
