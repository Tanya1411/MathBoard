// What a teacher has for free and what the owner of the site has added.
// Limits are checked only when something new begins: a lesson or a call is never cut, nothing is deleted,
// and pupils neither pay nor see a message about a limit.
// The record is found by the support code, which is made from the hash of the Google account. No name, no address.
export const PLAN_ACTIONS=['plan-state','plan-admin'];
const DAY=86400000,TRIAL=30*DAY,GRACE=7*DAY,MINUTE=60000;
const FREE={boards:5,homework:10,exam:1,minutes:120},FULL={boards:150,homework:null,exam:null,minutes:1200},OPEN={boards:150,homework:null,exam:null,minutes:null};
const COUNTED=['homework','exam','minutes'],ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const inside=(env,id,action,data)=>env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)});
const month=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit'}).formatToParts(now).filter(p=>p.type!=='literal').sort((a,b)=>a.type<b.type?1:-1).map(p=>p.value).join('-');

export async function supportCode(subject){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('support:'+subject)));
 return Array.from(bytes.slice(0,10),n=>ALPHABET[n&31]).join('');
}
export const cleanCode=v=>{const s=typeof v==='string'&&v.length<40?v.toUpperCase().replace(/[^0-9A-Z]/g,''):'',code=s.length===12&&s.startsWith('MB')?s.slice(2):s;return /^[2-9A-HJ-NP-Z]{10}$/.test(code)?code:''};
const shown=code=>'MB-'+code.slice(0,5)+'-'+code.slice(5);
// The code of the owner is public: rights come from the Google session that produces it.
const isOwner=(env,code)=>String(env.OWNER_CODES||'').split(',').map(cleanCode).includes(code);
const place=code=>'teacher-limits:'+code;

/* ---------- Requests to the record of one teacher ---------- */
// The first request creates the record. Whoever used the board before the limits has had their time to try it.
async function ask(env,subject,action,data={}){
 const code=await supportCode(subject),send=()=>inside(env,place(code),action,{...data,owner:isOwner(env,code)});
 let answer=await send();if(answer.status!==404)return answer;
 const boards=await count(env,subject),old=boards>0||await listed(env,subject);
 const made=await inside(env,place(code),'limit-store',{code,subject,trial:!old,boards});if(!made.ok)return made;
 return send();
}
async function count(env,subject){
 const list=await inside(env,'lasting-boards:'+subject,'lasting-row-list',{});if(!list.ok)throw Error('Boards unavailable');
 return (await list.json()).rows.length;
}
async function listed(env,subject){
 const list=await inside(env,'homework-list:'+subject,'homework-list',{});if(!list.ok)throw Error('Homework unavailable');
 const {works,sets}=await list.json();return works.length+sets.length>0;
}
// A fault in the bookkeeping must not stop a lesson, so everything below then behaves as if there were no limits.
async function calmly(work,otherwise=null){try{return await work()}catch{return otherwise}}
const refused=async answer=>answer.status===402?answer:null;
// Each returns a refusal to pass on, or null.
export const planBlocked=(env,subject)=>calmly(async()=>refused(await ask(env,subject,'limit-check',{what:'blocked'})));
export const planBoard=(env,subject)=>calmly(async()=>refused(await ask(env,subject,'limit-check',{what:'boards',boards:await count(env,subject)})));
export const planCall=(env,subject)=>calmly(async()=>refused(await ask(env,subject,'limit-check',{what:'minutes'})));
export const planTake=(env,subject,what)=>calmly(async()=>{
 const answer=await ask(env,subject,'limit-take',{what});
 return answer.status===402?{refusal:answer}:answer.ok?await answer.json():{};
},{});
export const planGive=(env,subject,what)=>calmly(()=>ask(env,subject,'limit-give',{what}));
export const planReplay=(env,subject)=>calmly(async()=>{const a=await ask(env,subject,'limit-view');return !a.ok||(await a.json()).plan!=='free'},true);
export const planSpend=(env,subject,ms)=>calmly(async()=>(await ask(env,subject,'limit-spend',{ms})).ok,false);
// A blocked account stays blocked after its data are gone; nothing else is kept.
export const planWipe=(env,subject)=>calmly(async()=>(await inside(env,place(await supportCode(subject)),'limit-wipe',{})).ok,false);

export async function planRequest(d,env,teacher){
 if(!teacher)return err('Teacher sign-in required',401);
 const mine=await supportCode(teacher),owner=isOwner(env,mine);
 if(d.action==='plan-state'){
  const answer=await ask(env,teacher,'limit-view',{boards:await count(env,teacher)});
  return answer.ok?json({...await answer.json(),owner}):answer;
 }
 if(!owner)return err('Owner only',403);
 const code=cleanCode(d.code);if(!code)return err('Invalid code');
 return inside(env,place(code),'limit-admin',{set:d.set,owner:isOwner(env,code)});
}

/* ---------- Inside the storage object ---------- */
function planOf(r,owner,now){
 if(owner||r.unlimited)return {plan:'unlimited',max:OPEN};
 if(r.until&&now<r.until+GRACE)return {plan:'full',until:r.until,...(now>=r.until?{grace:r.until+GRACE}:{}),max:FULL};
 if(r.trial>now)return {plan:'trial',until:r.trial,max:FULL};
 return {plan:'free',max:FREE};
}
function view(r,owner,now){
 const {max,...plan}=planOf(r,owner,now),extra=r.extra||{};
 return {code:shown(r.code),...plan,blocked:!!r.blocked&&!owner,first:r.first,month:r.month,
  used:{boards:r.boards||0,homework:r.used.homework||0,exam:r.used.exam||0,minutes:Math.ceil((r.used.minutes||0)/MINUTE)},
  max:Object.fromEntries(Object.entries(max).map(([k,n])=>[k,n===null?null:k==='boards'?Math.min(FULL.boards,n+(extra[k]||0)):n+(extra[k]||0)])),moreBoards:extra.boards||0};
}
export async function limitStorage(storage,action,d){
 const now=Date.now();let r=await storage.get('limits');
 if(action==='limit-store'){
  // An account deleted while it was blocked comes back blocked.
  if(!r?.first){r={code:d.code,first:now,trial:d.trial?now+TRIAL:0,month:month(now),used:{},extra:{},boards:d.boards,...(r?.blocked?{blocked:true}:{})};await storage.put('limits',r)}
  return json({ready:true});
 }
 if(action==='limit-wipe'){if(r?.blocked)await storage.put('limits',{blocked:true});else await storage.deleteAll();return json({deleted:true})}
 if(!r?.first)return err('Account unavailable',404);
 if(r.month!==month(now)){r.month=month(now);r.used={};r.extra=r.extra?.boards?{boards:r.extra.boards}:{};}
 if(Number.isInteger(d.boards)&&d.boards!==r.boards){r.boards=d.boards;await storage.put('limits',r)}
 const state=view(r,d.owner,now),refuse=what=>json({error:'Plan restricted',plan:{...state,what}},402);
 if(action==='limit-view')return json(state);
 if(action==='limit-spend'){if(Number.isFinite(d.ms)&&d.ms>0){r.used.minutes=(r.used.minutes||0)+Math.min(d.ms,2000*60*MINUTE);await storage.put('limits',r)}return json({saved:true})}
 if(action==='limit-give'){r.used[d.what]=Math.max(0,(r.used[d.what]||0)-1);await storage.put('limits',r);return json({saved:true})}
 if(action==='limit-check'||action==='limit-take'){
  if(state.blocked)return refuse('blocked');
  if(d.what==='blocked')return json({});
  const max=state.max[d.what];
  if(max!==null&&state.used[d.what]>=max)return refuse(d.what);
  if(action==='limit-check')return json({});
  r.used[d.what]=(r.used[d.what]||0)+1;await storage.put('limits',r);
  // The teacher hears about the limit before it is reached.
  const left=max===null?null:max-r.used[d.what];
  return json(left!==null&&left<=max*.2?{left}:{});
 }
 if(action==='limit-admin'){
  const set=d.set;
  if(set!==undefined){
   if(!set||typeof set!=='object')return err('Invalid change');
   if(set.plan==='free'){r.until=0;r.trial=0;r.unlimited=false}
   else if(set.plan==='unlimited')r.unlimited=true;
   else if(set.plan==='full'&&Number.isFinite(set.until)&&set.until>now&&set.until<now+800*DAY){r.until=set.until;r.unlimited=false}
   else if(typeof set.blocked==='boolean')r.blocked=set.blocked;
   else if(['boards',...COUNTED].includes(set.add)&&Number.isInteger(set.n)&&set.n>0&&set.n<=5000)(r.extra||={})[set.add]=(r.extra[set.add]||0)+set.n;
   else return err('Invalid change');
   await storage.put('limits',r);
  }
  return json(view(r,d.owner,now));
 }
 return err('Unknown action');
}
