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
const api={check,kind};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbTaskCheck=api;
})(typeof window==='object'?window:globalThis);
