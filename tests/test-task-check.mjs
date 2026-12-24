// The checker accepts every generated answer in the forms pupils type and rejects a changed number.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const load=name=>{const module={exports:{}};vm.runInNewContext(readFileSync(new URL('../public/'+name,import.meta.url),'utf8'),{module,Math});return module.exports};
const {check,kind}=load('task-check.js'),{topics,sets,generate}=load('topic-tasks.js');
let automatic=0,manual=0;
for(const topic of [...topics,...sets])for(let i=0;i<30;i++)for(const {text,answer,hint,level} of generate(topic)){
 const at=text+' => '+answer;
 assert(hint&&[1,2,3].includes(level),at);
 if(kind(answer)==='manual'){manual++;continue}
 automatic++;
 assert.equal(check(answer,answer,text),true,at);
 assert.equal(check(answer.replace(/−/g,'-').replace(/ (см|км|грн|год|м)[²³]?(\/\S+)?/g,'').replace(/ /g,'  '),answer,text),true,'typed '+at);
 const wrong=answer.replace(/\d+/,n=>+n+1);if(wrong!==answer)assert.notEqual(check(wrong,answer,text),true,'wrong '+wrong+' for '+at);
}
assert(automatic>manual*4,automatic+' '+manual);
const T=(typed,answer,question,expected)=>assert.equal(check(typed,answer,question),expected,typed+' for '+answer);
T('5/10','1/2','',true);T('0,5','1/2','',true);T('1 1/2','3/2','',true);T('2+3','5','',false);T('x=5','x = 5','',true);T('5','x = 5','',true);T('3;-2','−2; 3','',true);T('-2 і 3','−2; 3','',true);
T('(x-2)(x+2)','(x − 2)(x + 2)','Розкладіть на множники: x² − 4',true);T('x^2-4','(x − 2)(x + 2)','Розкладіть на множники: x² − 4',false);T('(x+2)(x-2)','(x − 2)(x + 2)','x² − 4',true);
T('1;2','(1; 2)','Розв’яжіть систему',true);T('(2;1)','(1; 2)','Розв’яжіть систему',false);T('x>3','x > 3','',true);T('[-3;+inf)','[−3; +∞)','',true);T('2√3 см','2√3 см','',true);T('sqrt(12)','2√3','',true);T('24 см 32 см2','24 см; 32 см²','',false);T('24; 32','24 см; 32 см²','',true);T('9pi','9π см²','',true);T('35 остача 2','35 (остача 2)','',true);T('4a','4a','',true);T('х=5','x = 5','',true);
T('constructor','x','',false);
T('2*3*25','2 · 3 · 5 · 5','',false);T('5*2*3*5','2 · 3 · 5 · 5','',true);T('(-7;3)','(−7; 3)','Розв’яжіть нерівність',true);T('-7;3','(−7; 3)','Розв’яжіть нерівність',false);T('[-7;3]','(−7; 3)','Розв’яжіть нерівність',false);
T('(5;2),(2;5)','(2; 5), (5; 2)','Розв’яжіть систему',true);T('4x²+12x+9','4x² + 12x + 9','Піднесіть до квадрата: (2x + 3)²',true);T('(2x+3)(2x+3)','4x² + 12x + 9','Піднесіть до квадрата: (2x + 3)²',false);T('x²-9','(x − 3)(x + 3)','Розкладіть на множники: x² − 9',false);T('6*10^6','6 · 10⁶','',true);T('cos^2 α','cos² α','',true);T('16а^6b^8','16a⁶b⁸','',true)
T('3;-3','x = −3; x = 3','',true);T('2;1','x = 1; y = 2','',false);
console.log(`PASS ${automatic} answers checked automatically, ${manual} left to the teacher`);
