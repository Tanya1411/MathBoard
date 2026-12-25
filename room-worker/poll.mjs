// A quick vote during a lesson: letters А–Г or А–Д, answered from any device in the room, a viewer's phone too.
// One vote at a time lives in the room, apart from the lesson. Only the teacher learns who chose what.
export const POLL_ACTIONS=['poll-start','poll-size','poll-vote','poll-finish','poll-clear'];
const LETTERS='АБВГД',LIFE=4*60*60*1000,LIVE=90_000;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const sizeOK=v=>v===4||v===5;
const letterOK=(poll,v)=>typeof v==='string'&&v.length===1&&LETTERS.slice(0,poll.size).includes(v);
// A person of a lasting board keeps one vote on all devices and after joining again.
const voter=m=>m.person||m.id;
// A vote forgotten on a lasting board must not greet the next lesson.
const current=(s,now)=>s.poll&&now-s.poll.id<LIFE?s.poll:null;

export function pollView(s,m,now=Date.now()){
 const poll=current(s,now);if(!poll||m.role==='pending')return null;
 const {id,size,open}=poll,answers=Object.values(poll.answers),right=poll.right||'';
 const votes=[...LETTERS.slice(0,size)].map(c=>answers.filter(a=>a.v===c).length);
 if(m.role!=='owner')return {id,size,open,my:poll.answers[voter(m)]?.v||'',...(open?{}:{right,votes})};
 const people=new Map(Object.entries(poll.answers).map(([key,a])=>[key,{...a}]));
 for(const x of s.members)if(!['owner','pending'].includes(x.role)){
  const known=people.get(voter(x));
  if(known)Object.assign(known,{label:x.label,alias:x.alias||''});
  else if(open&&now-x.seen<LIVE)people.set(voter(x),{v:'',label:x.label,alias:x.alias||''});
 }
 return {id,size,open,right,votes,people:[...people.values()]};
}
// Changes the vote inside the room. Returns an error response or {silent}: silent news concern the teacher alone.
export function pollChange(s,m,action,d,now){
 const poll=current(s,now);
 if(action==='poll-vote'){
  if(m.role==='owner')return err('Participants only',403);
  if(!poll||!poll.open||d.id!==poll.id)return err('Vote closed',409);
  if(!letterOK(poll,d.answer))return err('Invalid answer');
  poll.answers[voter(m)]={v:d.answer,label:m.label,alias:m.alias||''};
  return {silent:true};
 }
 if(m.role!=='owner')return err('Owner only',403);
 if(action==='poll-start'){
  if(!sizeOK(d.size))return err('Invalid vote');
  s.poll={id:Math.max(now,(s.poll?.id||0)+1),size:d.size,open:true,answers:{}};return {};
 }
 if(action==='poll-clear'){delete s.poll;return {}}
 if(!poll||d.id!==poll.id)return err('Vote closed',409);
 if(action==='poll-size'){
  if(!poll.open||!sizeOK(d.size))return err('Invalid vote');
  poll.size=d.size;
  for(const [key,a] of Object.entries(poll.answers))if(!letterOK(poll,a.v))delete poll.answers[key];
  return {};
 }
 // The right letter may be corrected after the vote has ended.
 if(d.right!==undefined&&!letterOK(poll,d.right))return err('Invalid answer');
 poll.open=false;if(d.right===undefined)delete poll.right;else poll.right=d.right;
 return {};
}
