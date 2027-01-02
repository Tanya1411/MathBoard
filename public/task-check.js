// Compares a typed answer with the right one. Shared by the board, homework pages and the room Worker.
(function(root){
'use strict';
const digits='⁰¹²³⁴⁵⁶⁷⁸⁹',signs={'⁻':'-','⁺':'+','ˣ':'x','ⁿ':'n','⁽':'(','⁾':')'};
// Units and words that a pupil may leave out.
const units=/(?<![а-яіїєґ])(?:км\/год|м\/с|см[23]|дм[23]|мм[23]|км[23]|м[23]|см|дм|мм|км|грн|год|кг|хв|%|°|од|г|м|с)(?![а-яіїєґ])/g;
function plain(value){
 return String(value).toLowerCase().trim().replace(/[−–—]/g,'-').replace(/[⋅·×*]/g,'*')
  .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ˣⁿ⁽⁾]+)/g,m=>'^('+[...m].map(c=>signs[c]||digits.indexOf(c)).join('')+')').replace(/\^\((-?\d+|[a-z])\)/g,'^$1')
  .replace(/[₀₁₂₃₄₅₆₇₈₉]/g,c=>'₀₁₂₃₄₅₆₇₈₉'.indexOf(c))
  .replace(/(?<![а-яіїєґ])а(?![а-яіїєґ])/g,'a').replace(/(?<![а-яіїєґ])х(?![а-яіїєґ])/g,'x').replace(/(?<![а-яіїєґ])у(?![а-яіїєґ])/g,'y').replace(/′|'|’/g,"'").replace(/sqrt|корінь(?:\s+з)?/g,'√')
  .replace(/(\d),(?=\d)/g,'$1.').replace(/(см|дм|мм|км|м)\^\(?([23])\)?/g,'$1$2').replace(/<=/g,'≤').replace(/>=/g,'≥')
  .replace(/нескінченність|безмежність|infinity|inf|∞/g,'∞').replace(/pi|(?<![а-яіїєґ])пі(?![а-яіїєґ])/g,'π').replace(/\s+/g,' ');
}
// A small arithmetic parser: numbers, letters, + - * / ^ √ and brackets. No code is ever evaluated.
function parse(source){
 const s=source.replace(/\s+/g,'');let i=0;
 const fail=()=>{throw Error('syntax')};
 function sum(){let v=product();while(s[i]==='+'||s[i]==='-'){const op=s[i++],w=product(),u=v;v=op==='+'?e=>u(e)+w(e):e=>u(e)-w(e)}return v}
 function product(){
  let v=unary();
  while(i<s.length&&s[i]!=='+'&&s[i]!=='-'&&s[i]!==')'){
   const op=s[i]==='*'||s[i]==='/'||s[i]===':'?s[i++]:'*',w=unary(),u=v;v=op==='*'?e=>u(e)*w(e):e=>u(e)/w(e);
  }
  return v;
 }
 function unary(){if(s[i]==='-'){i++;const v=unary();return e=>-v(e)}if(s[i]==='+')i++;return power()}
 function power(){const v=atom();if(s[i]!=='^')return v;i++;const w=s[i]==='-'?unary():power();return e=>Math.pow(v(e),w(e))}
 function atom(){
  if(s[i]==='√'){i++;const v=atom();return e=>Math.sqrt(v(e))}
  if(s[i]==='('){i++;const v=sum();if(s[i++]!==')')fail();return v}
  const n=s.slice(i).match(/^\d+(?:\.\d+)?/);if(n){i+=n[0].length;const v=Number(n[0]);return ()=>v}
  if(s[i]==='π'){i++;return ()=>Math.PI}
  if(/[a-z]/.test(s[i]||'')){const name=s[i++];return e=>Object.hasOwn(e,name)?e[name]:fail()}
  return fail();
 }
 const result=sum();if(i<s.length)fail();return result;
}
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
// A finished number: 5; −2,5; 3/4; 1 3/4; 2√3; 6π. An unfinished calculation such as 2+3 is not an answer.
function number(text){
 const t=text.trim();
 const mixed=t.match(/^(-?)(\d+) (\d+)\/(\d+)$/);
 if(mixed){const v=+mixed[2]+mixed[3]/mixed[4];return +mixed[4]?(mixed[1]?-v:v):NaN}
 if(!/^-?(?:\d+(?:\.\d+)?)?\*?(?:√\(?\d+\)?)?π?(?:\/\d+)?$/.test(t.replace(/ /g,''))||!/[\dπ]/.test(t))return NaN;
 try{return parse(t)({})}catch{return NaN}
}
const strip=text=>text.replace(units,'').replace(/ +/g,' ').trim();
const compact=text=>text.replace(/[\s*()]/g,'');
const unknown=/^(?:[a-z](?:\d|')?(?:\([a-z]\))?|cos α|sin α|tg α) ?= ?/;
// "3; 5", "3 і 5", "x = 3 або x = 5"
function list(text){return text.split(/;|\bта\b| і | та | або |,(?= )/).map(v=>strip(v).replace(unknown,'')).filter(Boolean)}
const isText=v=>/[а-яіїєґ]{3}/.test(v);
function kind(answer){
 const a=plain(answer),s=strip(a);
 if(/[∈±]/.test(a)||isText(s.replace(/остача|дійсних|коренів|немає|корені|один|два|сума|добуток|медіана|розмах|найбільше|найменше|максимум|мінімум/g,'')))return 'manual';
 if(/[а-яіїєґ]{3}/.test(s)||/[=:].*;.*[=:]/.test(s))return 'parts';
 if(/^\([^∞∪]*;[^∞∪]*\)$/.test(s)&&!/[<>≤≥]/.test(s))return 'point';
 if(/[<>≤≥≠∪]|∞|^[\[(].*;.*[\])]$/.test(s))return 'exact';
 if(list(s).every(v=>Number.isFinite(number(v))))return 'numbers';
 return 'expression';
}
const numbersIn=text=>(text.replace(/[a-z]_?\d+(?= ?=)|(?<=[a-z])[₀-₉]/g,'').match(/-?\d+(?:\.\d+)?(?:\/\d+)?/g)||[]).map(number);
// Whether a square of a whole number can still be taken out of the root.
const square=n=>{for(let i=2;i*i<=n;i++)if(n%(i*i)===0)return true;return Number(n)<2};
function sameList(a,b,ordered){
 if(a.length!==b.length||!a.length)return false;
 const x=[...a],y=[...b];if(!ordered){x.sort((p,q)=>p-q);y.sort((p,q)=>p-q)}
 return x.every((v,i)=>near(v,y[i]));
}
// true, false, or null when only a person can judge the answer.
function check(typed,answer,question=''){
 const given=plain(typed);if(!given)return false;
 const right=plain(answer),how=kind(answer);
 const interval=how==='point'||how==='exact';
 if(!interval&&compact(given)===compact(right))return true;
 if(how==='manual')return null;
 // «x = −3; x = 3» lists roots in any order; «x = 1; y = 2» does not.
 if(how==='parts')return sameList(numbersIn(strip(given)),numbersIn(strip(right)),!/^([a-z])\S? ?=[^=;]*(; ?\1\S? ?=[^=;]*)+$/.test(strip(right)));
 if(how==='exact'){
  const form=v=>strip(v).replace(/ /g,'').replace(/\+∞/g,'∞').replace(/[u∪]/g,'∪').replace(/^x∈/,'').replace(/,/g,';').replace(/!=/g,'≠');
  return form(given)===form(right);
 }
 // One point or several: brackets may be omitted for one, the order of points does not matter.
 // An open interval looks the same, so the question decides.
 if(how==='point'){
  if(/нерівн|визначення/.test(question))return compact(given)===compact(right)&&/^\(.*\)$/.test(given);
  const tuples=v=>strip(v).split(/\)[^(]*\(/).map(numbersIn),a=tuples(given),b=tuples(right);
  return a.length===b.length&&b.every(x=>a.some(y=>sameList(x,y,true)));
 }
 if(how==='numbers'){
  // √48 or √36 is the task itself, and 2√12 is a root not taken out to the end.
  if(/Винесіть|Спростіть|Обчисліть|Звільніться/.test(question)&&(given.match(/(?<=√\(?)\d+(?![\d.])/g)||[]).some(square))return false;
  const a=list(given).map(number),b=list(strip(right)).map(number);
  return a.every(Number.isFinite)&&sameList(a,b,false);
 }
 // Copying the expression from the question is not a solution.
 const g=strip(given).replace(/^(?:[a-z]'?(?:\([a-z]\))?) ?= ?/,''),r=strip(right).replace(/^(?:[a-z]'?(?:\([a-z]\))?) ?= ?/,'');
 if(compact(g).length>3&&compact(plain(question)).includes(compact(g)))return false;
 // A factorised answer keeps its brackets; an expanded one has none.
 if(/Розкладіть/.test(question)&&r.includes('(')&&!g.includes('('))return false;
 if(/множення|Піднесіть|Спростіть/.test(question)&&!r.includes('(')&&/[a-z]/.test(r)&&g.includes('('))return false;
 // Prime factors and standard form: the same factors in any order.
 if(!/[a-zα-ω]/.test(r)){const parts=v=>v.replace(/[\s()]/g,'').split('*').sort().join('*');return parts(g)===parts(r)}
 const sides=v=>v.split('=');const gs=sides(g),rs=sides(r);
 if(gs.length!==rs.length||gs.length>2)return false;
 const whole=v=>v.length===2?'('+v[0]+')-('+v[1]+')':v[0].replace(/\+ ?c$/,'');
 let q;try{q=parse(whole(rs))}catch{return null}
 try{
  const p=parse(whole(gs));let compared=0;
  for(const at of [1.37,2.91,-1.73,4.19,.53,7.07]){
   const env={};for(const [i,c] of [...'abcdfghklmnpqrstuvwxyz'].entries())env[c]=at+i*.317;
   const u=p(env),v=q(env);if(!Number.isFinite(u)&&!Number.isFinite(v))continue;
   if(!near(u,v))return false;compared++;
  }
  return compared>1;
 }catch{return false}
}
// Where a typed text has fractions: a list of strings, {n,d} for a fraction and {p} for brackets with a fraction inside.
// The text itself keeps its slash: it is what is compared, searched and edited. Units such as км/год stay as they are.
const RUN=/(?:(?:sin|cos|tg|ctg|log|ln|lg)[²³]? ?)?[\dA-Za-zα-ωπ√∛°⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ₀-₉^]+(?:[.,]\d+)?!?/y,UP=/(?:!|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+|\^\(?-?[\da-z]+\)?)/y;
function closing(s,i){let d=0;for(let k=i;k<s.length;k++){if(s[k]==='(')d++;else if(s[k]===')'&&!--d)return k}return -1}
// A factor or a product written without signs, such as 5x² or 3(x − 1)², from the place i; returns its end.
function operand(s,i){
 let k=i;
 for(;;){
  if(s[k]==='('){const e=closing(s,k);if(e<0)break;k=e+1;UP.lastIndex=k;const m=UP.exec(s);if(m)k+=m[0].length;continue}
  RUN.lastIndex=k;const m=RUN.exec(s);if(!m)break;k+=m[0].length;
 }
 return k;
}
const bare=s=>s[0]==='('&&closing(s,0)===s.length-1?s.slice(1,-1):s;
function fractions(text){
 const s=String(text),out=[];let i=0,buf='';
 const flush=()=>{if(buf){out.push(buf);buf=''}},letter=c=>!!c&&/[А-Яа-яІіЇїЄєҐґ]/.test(c);
 if(!s.includes('/'))return s?[s]:[];
 while(i<s.length){
  const end=letter(s[i-1])||s[i-1]==='/'?i:operand(s,i);
  if(end>i){
   const slash=/^ ?\/ ?/.exec(s.slice(end)),from=slash?end+slash[0].length:0,sign=slash&&/^[−-]/.test(s.slice(from))?1:0,to=slash?operand(s,from+sign):0;
   if(slash&&to>from+sign&&!letter(s[to])&&s[to]!=='/'){const n=s.slice(i,end),d=s.slice(from,to);flush();out.push({n:fractions(bare(n)),d:fractions(bare(d)),size:to-i,parts:[n,s.slice(end,from),d]});i=to;continue}
   if(s[i]==='('){
    const e=closing(s,i),inside=fractions(s.slice(i+1,e));
    if(inside.some(v=>typeof v!=='string')){flush();out.push({p:inside,size:e+1-i});i=e+1;continue}
   }
   // The rest of a product may still hold a fraction in brackets.
   const step=s[i]==='('?closing(s,i)+1:(RUN.lastIndex=i,i+RUN.exec(s)[0].length);buf+=s.slice(i,step);i=step;continue;
  }
  buf+=s[i++];
 }
 flush();return out;
}
// The same for any text on a page or on the board: a date, a counter or a name with a slash, such as «Крок 1/4» or PDF/PNG, is no fraction.
const COUNTED=/(?:крок|частина|рядок|сторінка|сторінки|слайд|картка|завдання|спроба|етап|урок|обрані|записів|виконано|таблиця|пройдено|стор\.)[:\s]*$/i,COUNTS=/^\s*(?:клас|кл\.|стор|завершено|виконано|онлайн|· *[А-Яа-яІіЇїЄєҐґ])/i;
function isFraction(s,at,v){
 const raw=s.slice(at,at+v.size),[n,,d]=v.parts,left=s.slice(0,at),right=s.slice(at+v.size),word=/^[A-Za-z]+\d*$/;
 if(/[./:@\\&=?][\w-]*$/.test(left)&&/[A-Za-z]{3}/.test(raw)||/[./:@\\]$/.test(left)||/^\.[A-Za-z]/.test(right))return false; // An address or a file.
 if(/[\dA-Za-z]$/.test(left)&&/^\d/.test(raw))return false; // 01/09/2026
 if(word.test(n)&&word.test(d)&&/[A-Za-z]{3}|[A-Z]{2}\d/.test(raw))return false;
 if(/[A-Za-z]{5}/.test(raw)||/(?<![\d.,])0\d/.test(raw)||raw==='24/7'||/^\d+° ?\/ ?\d+°$/.test(raw))return false;
 if(/^[\d.]+ \/ [\d.]+$/.test(raw)&&!/=\s*$/.test(left)&&!/^\s*=/.test(right))return false; // 2 / 5, a page of pages
 return !(/^\d+ ?\/ ?\d+$/.test(raw)&&(COUNTED.test(left)||COUNTS.test(right))||/^x\/y$/.test(raw)&&COUNTED.test(left));
}
function inText(text){
 const s=String(text??''),out=[];if(!s.includes('/'))return s?[s]:[];
 const add=v=>{if(typeof v==='string'&&typeof out.at(-1)==='string')out[out.length-1]+=v;else out.push(v)};
 let at=0;
 for(const v of fractions(s)){
  const size=typeof v==='string'?v.length:v.size,raw=s.slice(at,at+size);
  if(v.n)add(isFraction(s,at,v)?v:raw);
  else if(v.p){const inside=inText(raw.slice(1,-1));add(inside.every(x=>typeof x==='string')?raw:{p:inside,size})}
  else add(v);
  at+=size;
 }
 return out;
}
// Words for wrapping a line: a fraction, with what touches it, is never torn.
function words(line,find=fractions){
 const out=[];let word='';
 const put=(v,whole)=>{if(whole){word+=v;return}for(const part of v.match(/\s+|\S+/g)||[]){word+=part;if(/\s/.test(part)){out.push(word);word=''}}};
 for(const v of pieces(line,find))put(v.raw,v.whole);
 if(word)out.push(word);return out;
}
const pieces=(line,find)=>{const out=[];let at=0;for(const v of find(line)){const raw=typeof v==='string'?v:line.slice(at,at+v.size);out.push({raw,whole:typeof v!=='string'});at+=raw.length}return out};
const api={check,kind,fractions,inText,words};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbTaskCheck=api;
})(typeof window==='object'?window:globalThis);
