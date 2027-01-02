// Mistakes come back: which tasks a pupil gets a few days after homework. A mistake is named by the `ref` of a library
// task or, when the teacher graded the work or wrote the task, by the title of a topic.
import lib from '../public/topic-tasks.js';
export const AGAIN_DAYS=3,AGAIN_HOUR=17;
const MOST=3;
// A type of a ready test belongs to a topic of the library, and goes by its title.
const topicOf=ref=>{const cut=String(ref).lastIndexOf('|'),i=ref.slice(cut+1),t=[...lib.topics,...lib.tests].find(t=>t.key===ref.slice(0,cut));return /^\d+$/.test(i)&&t?.make[i]?t.of?{...t,title:t.of[i]}:t:null};
// '' when nothing similar can be made.
export const missOf=task=>topicOf(task.ref||'')?task.ref:lib.topics.some(t=>t.title===task.topic)?task.topic:'';
// The teacher grades by topics. Exact tasks that the board has already found stay, unless their topic is graded without mistakes.
export function withGrade(before,misses,graded){
 const exact=before.filter(m=>{const t=topicOf(m)?.title;return t&&(misses.includes(t)||!graded.includes(t))}),covered=exact.map(m=>topicOf(m).title);
 return [...exact,...misses.filter(m=>!covered.includes(m))];
}
// Generators to try for one mistake. A topic gives its easier tasks first and the hardest never, unless there is nothing else.
function refsOf(miss){
 if(topicOf(miss))return [miss];
 const t=lib.topics.find(t=>t.title===miss);if(!t)return [];
 const level=i=>Number(t.hints[i][0]),all=lib.tools.shuffled(t.make.map((_,i)=>i)).sort((a,b)=>level(a)-level(b)),easy=all.filter(i=>level(i)<3);
 return (easy.length?easy:all).map(i=>t.key+'|'+i);
}
// Two tasks after one mistake, three after more. Every topic is met once before any of them repeats.
export function againTasks(misses){
 const seen=new Map(),kinds=[...new Set(misses)].map(refsOf).filter(r=>r.length)
  .map(refs=>{const key=topicOf(refs[0]).key,n=seen.get(key)||0;seen.set(key,n+1);return {refs,n}}).sort((a,b)=>a.n-b.n).slice(0,MOST);
 const tasks=[],wanted=kinds.length&&Math.min(MOST,Math.max(2,kinds.length));
 for(let i=0;tasks.length<wanted&&i<30;i++){
  const {refs}=kinds[i%kinds.length],task=lib.similar(refs[Math.floor(i/kinds.length)%refs.length]);
  if(!tasks.some(t=>t.text===task.text))tasks.push(task);
 }
 return tasks;
}
export function againTitle(tasks){
 let title='';
 for(const name of new Set(tasks.map(t=>t.topic))){const next=(title?title+', ':'Повторення: ')+name;if(next.length>80)break;title=next}
 return title||'Повторення';
}
