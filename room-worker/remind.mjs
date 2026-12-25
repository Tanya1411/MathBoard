// Telegram reminders. One storage object per teacher holds the coming lesson times and connected chats,
// one per personal link and one per chat. Pupils are random ids from the teacher's private list: a name
// arrives only if the teacher asks for names in their own messages, and a debt is passed on, never stored.
export const REMIND_ACTIONS=['remind-read','remind-set','remind-plan','remind-link','remind-unlink','remind-pay','remind-homework','remind-off'];
export const remindBodyLimit=action=>action==='remind-plan'?90000:2048;
const MINUTE=60000,HOUR=60*MINUTE,LEADS=[1440,180,60,15];
const MAX_LINKS=300,MAX_CHATS=40,MAX_LESSONS=1500,MAX_TEACHERS=30,HOURLY=300,BATCH=40;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const validSid=v=>typeof v==='string'&&/^[A-Za-z0-9][\w-]{0,63}$/.test(v);
const whole=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const line=(v,max)=>typeof v==='string'?v.normalize('NFC').replace(/\s+/g,' ').trim().slice(0,max):'';
const inside=(env,id,action,data={})=>env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)});
const account=subject=>'reminders:'+subject,linkObject=token=>'remind-link:'+token,chatObject=chat=>'remind-chat:'+chat;
const siteOf=env=>String(env.ALLOWED_ORIGIN||'').split(',')[0].trim();

/* ---------- Telegram ---------- */
const botToken=env=>{const t=String(env.TELEGRAM_BOT_TOKEN||'').trim();return /^\d{5,20}:[\w-]{30,100}$/.test(t)?t:''};
async function telegram(env,method,data){
 try{
  const r=await fetch('https://api.telegram.org/bot'+botToken(env)+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),redirect:'manual',signal:AbortSignal.timeout(10000)});
  const d=await r.json();return d&&typeof d==='object'?d:{ok:false};
 }catch{return {ok:false}}
}
let known={token:'',until:0,bot:null},hooked='';
async function botOf(env){
 const token=botToken(env);
 if(!token)return {problem:env.TELEGRAM_BOT_TOKEN?'invalid':'missing'};
 if(known.token===token&&Date.now()<known.until)return known.bot;
 const d=await telegram(env,'getMe',{}),name=d.result?.username;
 const bot=d.ok&&/^\w{3,64}$/.test(name||'')?{name}:{problem:d.error_code===401||d.error_code===404?'invalid':'unavailable'};
 known={token,bot,until:Date.now()+(bot.name?HOUR:MINUTE)};return bot;
}
const hookSecret=env=>digest('mathboard-telegram-v1:'+botToken(env)+':'+(env.TEACHER_SESSION_SECRET||env.ROOM_CREATE_KEY));
// The bot is pointed at this Worker by itself, so the owner only has to save its token.
async function ensureHook(env,url){
 const mark=botToken(env)+url;if(hooked===mark)return true;
 const d=await telegram(env,'setWebhook',{url,secret_token:await hookSecret(env),allowed_updates:['message'],max_connections:10});
 if(d.ok)hooked=mark;return d.ok===true;
}
async function send(env,chat,text){
 const d=await telegram(env,'sendMessage',{chat_id:chat,text,link_preview_options:{is_disabled:true}});
 if(d.ok)return 'sent';
 return d.error_code===403||d.error_code===400&&/chat not found|deactivated/i.test(d.description||'')?'gone':'retry';
}

/* ---------- Texts ---------- */
const MONTHS=['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
function local(at,zone){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,date:Number(p.day)+' '+MONTHS[p.month-1],time:p.hour+':'+p.minute}}
export function whenText(at,now,zone){
 const l=local(at,zone),today=local(now,zone).day,tomorrow=new Date(Date.parse(today+'T00:00:00Z')+24*HOUR).toISOString().slice(0,10);
 return (l.day===today?'сьогодні':l.day===tomorrow?'завтра, '+l.date+',':l.date)+' '+(l.time.startsWith('11:')?'об ':'о ')+l.time;
}
const homeworkURL=(env,id)=>siteOf(env)+'/homework.html#'+id;
function lessonText(m,env,now,board){
 const head='⏰ Заняття '+whenText(m.at,now,m.zone)+' ('+m.min+' хв)';
 if(m.teacher)return head+(m.name?'\n'+m.name:'');
 return head+(board?'\nДошка: '+board:'')+(m.homework?'\n\n📝 Домашнє завдання «'+m.homework.title+'»: '+homeworkURL(env,m.homework.id):'');
}

/* ---------- Requests of the teacher ---------- */
export async function remindRequest(d,env,teacher,hookURL){
 const action=d.action;
 if(action==='remind-read'){
  const bot=await botOf(env);
  if(!teacher)return json({bot});
  const own=await inside(env,account(teacher),action);return own.ok?json({bot,...await own.json()}):own;
 }
 if(!teacher)return err('Teacher sign-in required',401);
 const home=account(teacher);
 if(action==='remind-off')return await remindWipe(env,teacher)?json({off:true}):err('Reminders not removed',503);
 if(action==='remind-set'){
  if(!Array.isArray(d.leads)||!d.leads.length||!d.leads.every(x=>LEADS.includes(x))||typeof d.names!=='boolean')return err('Invalid settings');
  return inside(env,home,action,{subject:teacher,leads:LEADS.filter(x=>d.leads.includes(x)),names:d.names});
 }
 if(action==='remind-plan'){const plan=cleanPlan(d);return plan?inside(env,home,action,{subject:teacher,...plan}):err('Invalid plan')}
 const me=d.me===true;if(!me&&!validSid(d.sid))return err('Invalid pupil');
 const target=me?{me}:{sid:d.sid};
 if(action==='remind-unlink')return unlink(env,teacher,target);
 const bot=await botOf(env);if(!bot.name)return err('Bot unavailable',503);
 if(action==='remind-link'){
  if(!await ensureHook(env,hookURL))return err('Bot unavailable',503);
  const made=await inside(env,home,action,{subject:teacher,...target});if(!made.ok)return made;
  const {token,old}=await made.json();if(old)await inside(env,linkObject(old),'remind-wipe');
  // Repeated on every request, so an interrupted creation is completed by the next one.
  const saved=await inside(env,linkObject(token),'remind-link-store',{subject:teacher,...target});if(!saved.ok)return saved;
  return json({url:'https://t.me/'+bot.name+'?start='+token});
 }
 let text;
 if(action==='remind-pay'){
  if(!whole(d.sum,1,1e7))return err('Invalid sum');
  text='💳 Нагадування про оплату занять: '+String(d.sum).replace(/\B(?=(\d{3})+$)/g,' ')+' ₴.\nЯкщо ви вже оплатили, напишіть викладачу.';
 }else{
  const title=line(d.title,80);if(!title||!valid(d.id))return err('Invalid homework');
  text='📝 Домашнє завдання «'+title+'»: '+homeworkURL(env,d.id);
 }
 const to=await inside(env,home,'remind-chats',{sid:d.sid,...(action==='remind-homework'?{homework:{id:d.id,title:line(d.title,80)}}:{})});if(!to.ok)return to;
 const {chats}=await to.json(),results=await Promise.all(chats.map(chat=>send(env,chat,text)));
 for(const [i,r] of results.entries())if(r==='gone')await leave(env,teacher,target,chats[i]);
 return json({sent:results.filter(r=>r==='sent').length,failed:results.filter(r=>r==='retry').length});
}
function cleanPlan(d){
 if(typeof d.zone!=='string'||!/^[\w+/-]{1,64}$/.test(d.zone)||!valid(d.mark)||!Array.isArray(d.sids)||d.sids.length>MAX_LINKS||!d.sids.every(validSid)||!Array.isArray(d.lessons)||d.lessons.length>MAX_LESSONS)return null;
 try{local(Date.now(),d.zone)}catch{return null}
 const horizon=Date.now()+100*24*HOUR;
 // Lesson: index of the pupil, start in minutes since 1970, length in minutes. For a member of a group also
 // the index of the group: its board is used and the teacher, who hears about the group, gets no second message.
 if(!d.lessons.every(l=>Array.isArray(l)&&[3,4].includes(l.length)&&whole(l[0],0,d.sids.length-1)&&whole(l[1],1,horizon/MINUTE)&&whole(l[2],5,600)&&(l.length===3||whole(l[3],0,d.sids.length-1))))return null;
 const names={};if(d.names&&typeof d.names==='object')for(const sid of d.sids){const n=Object.hasOwn(d.names,sid)?line(d.names[sid],80):'';if(n)names[sid]=n}
 return {zone:d.zone,mark:d.mark,sids:d.sids,lessons:d.lessons,names};
}
async function leave(env,subject,target,chat){
 await inside(env,account(subject),'remind-leave',{...target,chat});
 await inside(env,chatObject(chat),'remind-chat-drop',{subject,...target});
}
async function unlink(env,subject,target){
 const gone=await inside(env,account(subject),'remind-unlink',target);if(!gone.ok)return gone;
 const {token,chats}=await gone.json();
 if(token)await inside(env,linkObject(token),'remind-wipe');
 for(const chat of chats)await inside(env,chatObject(chat),'remind-chat-drop',{subject,...target});
 return json({removed:true});
}
// Everything about reminders is removed when the teacher turns them off or deletes the account.
export async function remindWipe(env,subject){
 const list=await inside(env,account(subject),'remind-targets');if(!list.ok)return false;
 for(const target of (await list.json()).targets)if(!(await unlink(env,subject,target)).ok)return false;
 return (await inside(env,account(subject),'remind-wipe')).ok;
}

/* ---------- Messages from Telegram ---------- */
export async function remindWebhook(req,env){
 const ok=new Response('',{status:200}),given=req.headers.get('X-Telegram-Bot-Api-Secret-Token')||'';
 if(req.method!=='POST'||!botToken(env)||await digest(given)!==await digest(await hookSecret(env)))return new Response('',{status:403});
 if(Number(req.headers.get('content-length')||0)>200000)return ok;
 let m;try{m=JSON.parse(await req.text()).message}catch{return ok}
 const chat=m?.chat?.id;if(m?.chat?.type!=='private'||!whole(chat,1,Number.MAX_SAFE_INTEGER)||typeof m.text!=='string')return ok;
 // Telegram carries out the answer to its own request, which saves a call.
 const reply=text=>Response.json({method:'sendMessage',chat_id:chat,text});
 const start=m.text.match(/^\/start ([a-f0-9]{64})$/);
 if(start){
  const link=await inside(env,linkObject(start[1]),'remind-link-read');if(!link.ok)return reply('Це посилання вже не діє. Попросіть у викладача нове.');
  const {subject,...target}=await link.json();
  // The list of the chat goes first: without it /stop could not find the teacher.
  const listed=await inside(env,chatObject(chat),'remind-chat-add',{subject,...target});if(!listed.ok)return reply('Забагато підключень. Надішліть /stop і відкрийте посилання ще раз.');
  const joined=await inside(env,account(subject),'remind-join',{...target,token:start[1],chat});
  if(!joined.ok)return reply(joined.status===429?'За цим посиланням уже підключено забагато людей.':'Це посилання вже не діє. Попросіть у викладача нове.');
  if(target.me)await inside(env,linkObject(start[1]),'remind-wipe');
  const {next,zone}=await joined.json();
  return reply((target.me?'Готово! Сюди приходитимуть нагадування про ваші заняття.':'Готово! Сюди приходитимуть нагадування про заняття, домашні завдання й оплату.')+(next?'\nНаступне заняття: '+whenText(next,Date.now(),zone)+'.':'')+'\n\nВимкнути: /stop');
 }
 if(/^\/stop(@\w+)?$/.test(m.text.trim())){
  const {links}=await (await inside(env,chatObject(chat),'remind-chat-list')).json();
  for(const {subject,...target} of links)await inside(env,account(subject),'remind-leave',{...target,chat});
  await inside(env,chatObject(chat),'remind-wipe');
  return reply('Нагадування вимкнено. Щоб увімкнути їх знову, відкрийте посилання від викладача.');
 }
 return reply('Цей бот лише нагадує про заняття. Щоб підключитися, відкрийте посилання від викладача. Вимкнути нагадування: /stop');
}

/* ---------- Inside a storage object ---------- */
const fresh=subject=>({subject,leads:[1440,60],names:false,cursor:Date.now()});
const keyOf=d=>d.me?'me':'link:'+d.sid;
const links=async storage=>new Map([...await storage.list({prefix:'link:'})].map(([k,v])=>[k.slice(5),v]));
const emptyPlan={zone:'Europe/Kyiv',mark:'',sids:[],lessons:[],names:{}};
function nextFire(state,plan){let next=0;for(const [,at] of plan.lessons)for(const lead of state.leads){const t=(at-lead)*MINUTE;if(t>state.cursor&&(!next||t<next))next=t}return next}
// Messages that Telegram has not taken yet are tried again, whatever the teacher changes meanwhile.
async function schedule(storage,state,plan,retry=MINUTE){
 const next=nextFire(state,plan),soon=(await storage.get('remind-out'))?.length?Date.now()+retry:0;
 if(next||soon)await storage.setAlarm(Math.min(next||Infinity,soon||Infinity));else await storage.deleteAlarm();
}
export async function remindStorage(storage,action,d){
 if(action==='remind-wipe'){await storage.deleteAll();await storage.deleteAlarm();return json({deleted:true})}
 // A personal link.
 if(action==='remind-link-store'){await storage.put('remind-link',{subject:d.subject,...(d.me?{me:true}:{sid:d.sid})});return json({saved:true})}
 if(action==='remind-link-read'){const link=await storage.get('remind-link');return link?json(link):err('Link invalid',404)}
 // A Telegram chat: which teachers write to it.
 if(action.startsWith('remind-chat-')){
  const all=await storage.get('remind-chat')||[],same=x=>x.subject===d.subject&&(d.me?x.me:x.sid===d.sid);
  if(action==='remind-chat-list')return json({links:all});
  const rest=all.filter(x=>!same(x));
  if(action==='remind-chat-add'){if(rest.length>=MAX_TEACHERS)return err('Too many links',429);rest.push({subject:d.subject,...(d.me?{me:true}:{sid:d.sid})})}
  if(rest.length)await storage.put('remind-chat',rest);else await storage.deleteAll();
  return json({saved:true});
 }
 // The teacher's own object.
 const now=Date.now(),state=await storage.get('remind'),key=keyOf(d);
 if(action==='remind-read'){
  if(!state)return json({active:false,leads:fresh('').leads,names:false,me:false,links:{},mark:''});
  const plan=await storage.get('remind-plan')||emptyPlan,me=await storage.get('me');
  return json({active:true,leads:state.leads,names:state.names,me:!!me?.chats.length,links:Object.fromEntries([...await links(storage)].map(([sid,l])=>[sid,l.chats.length])),mark:plan.mark});
 }
 if(action==='remind-targets')return json({targets:[...(await storage.get('me')?[{me:true}]:[]),...[...(await links(storage)).keys()].map(sid=>({sid}))]});
 if(action==='remind-set'){
  const next={...state||fresh(d.subject),leads:d.leads,names:d.names},plan=await storage.get('remind-plan')||emptyPlan;
  if(!d.names)plan.names={};
  await storage.put({remind:next,'remind-plan':plan});await schedule(storage,next,plan);return json({saved:true});
 }
 if(action==='remind-plan'){
  if(!state)return err('Reminders are off',409);
  const plan={zone:d.zone,mark:d.mark,sids:d.sids,lessons:d.lessons.filter(l=>l[1]*MINUTE>now),names:state.names?d.names:{}};
  // A new schedule never brings back moments that have passed, except those the alarm is just about to handle.
  const next={...state,cursor:Math.max(state.cursor,now-2*MINUTE)};
  await storage.put({remind:next,'remind-plan':plan});await schedule(storage,next,plan);
  return json({saved:true});
 }
 if(action==='remind-link'){
  const old=await storage.get(key);
  if(!state)await storage.put('remind',fresh(d.subject));
  if(d.me){
   // The teacher's messages may contain names, so this link works once and for an hour.
   const row={token:random(),until:now+HOUR,chats:old?.chats||[]};await storage.put(key,row);return json({token:row.token,...(old?.token?{old:old.token}:{})});
  }
  if(old)return json({token:old.token});
  if((await links(storage)).size>=MAX_LINKS)return err('Link limit',429);
  const row={token:random(),chats:[]};await storage.put(key,row);return json({token:row.token});
 }
 const row=await storage.get(key);
 if(action==='remind-unlink'){await storage.delete(key);return json({token:row?.token||'',chats:row?.chats||[]})}
 if(action==='remind-leave'){if(row)await storage.put(key,{...row,chats:row.chats.filter(c=>c!==d.chat)});return json({saved:true})}
 if(!state||!row)return err('Not connected',404);
 if(action==='remind-join'){
  if(row.token!==d.token||row.until&&now>row.until)return err('Link invalid',404);
  // The teacher has one chat; a pupil's link also serves the parents or the whole group.
  const chats=d.me?[d.chat]:[...row.chats.filter(c=>c!==d.chat),d.chat];if(chats.length>MAX_CHATS)return err('Too many chats',429);
  await storage.put(key,{...row,chats,...(d.me?{token:'',until:0}:{})});
  const plan=await storage.get('remind-plan')||emptyPlan,mine=plan.lessons.filter(l=>(d.me||plan.sids[l[0]]===d.sid)&&l[1]*MINUTE>now).map(l=>l[1]);
  return json({next:mine.length?Math.min(...mine)*MINUTE:0,zone:plan.zone});
 }
 if(action==='remind-chats'){
  const hour=Math.floor(now/HOUR),used=state.hour===hour?state.used:0;
  if(used+row.chats.length>HOURLY)return err('Too many messages',429);
  await storage.put('remind',{...state,hour,used:used+row.chats.length});
  if(d.homework)await storage.put(key,{...row,homework:{...d.homework,at:now}});
  return json({chats:row.chats});
 }
 return err('Unknown action');
}

// Which messages are due. If several moments of one lesson were missed, it is still mentioned once.
async function collect(storage,state,now){
 const plan=await storage.get('remind-plan')||emptyPlan,all=await links(storage),me=await storage.get('me'),out=(await storage.get('remind-out')||[]).filter(m=>m.at>now);
 const nearest=Math.min(...state.leads),first=new Map();
 for(const [i,at] of plan.lessons){const t=at*MINUTE,sid=plan.sids[i],given=all.get(sid)?.homework?.at||0;if(t>given&&t>now&&!(first.get(sid)<t))first.set(sid,t)}
 for(const [i,start,min,group] of plan.lessons){
  const at=start*MINUTE,sid=plan.sids[i];if(at<=now)continue;
  const due=state.leads.filter(lead=>{const t=at-lead*MINUTE;return t>state.cursor&&t<=now});if(!due.length)continue;
  const last=due.includes(nearest),link=all.get(sid),m={at,min,zone:plan.zone,...(group===undefined?{}:{board:plan.sids[group]})};
  if(link){
   const homework=link.homework&&first.get(sid)===at?link.homework:null;
   for(const chat of link.chats){
    const extra=homework?{homework:{id:homework.id,title:homework.title}}:{};
    // Somebody may have opened both the link of the group and their own: one lesson, one message.
    const twin=out.find(x=>!x.teacher&&x.chat===chat&&x.at===at&&(x.board||x.sid)===(m.board||sid));
    if(!twin)out.push({...m,sid,chat,...extra});else if(!twin.homework)Object.assign(twin,extra);
   }
   // Homework is mentioned up to the next lesson only.
   if(homework&&last){delete link.homework;await storage.put('link:'+sid,link)}
  }
  if(last&&me&&group===undefined)for(const chat of me.chats)out.push({...m,sid,teacher:true,chat,...(state.names&&plan.names[sid]?{name:plan.names[sid]}:{})});
 }
 const next={...state,cursor:Math.max(state.cursor,now)};
 // Saved before sending: after a crash the remaining messages are still sent.
 await storage.put({remind:next,'remind-out':out});await schedule(storage,next,plan);
 return out;
}
// Sending happens outside of the lock, because Telegram may answer slowly.
export async function remindAlarm(storage,env,lock){
 if(!await storage.get('remind'))return false;
 const batch=await lock(async()=>{const state=await storage.get('remind');return state?(await collect(storage,state,Date.now())).slice(0,BATCH):[]});
 if(!batch.length)return true;
 const {subject}=await storage.get('remind')||{},boards=new Map();
 for(const sid of new Set(batch.filter(m=>!m.teacher).map(m=>m.board||m.sid))){
  try{const {row}=await (await inside(env,'lasting-boards:'+subject,'lasting-row-read',{sid})).json();if(row?.code)boards.set(sid,siteOf(env)+'/#'+row.code)}catch{}
 }
 const results=await Promise.all(batch.map(m=>send(env,m.chat,lessonText(m,env,Date.now(),boards.get(m.board||m.sid)))));
 const id=m=>[m.at,m.chat,m.sid||'',!!m.teacher].join();
 const finished=new Set(batch.filter((m,i)=>results[i]!=='retry').map(id));
 await lock(async()=>{
  const state=await storage.get('remind');if(!state)return;
  for(const [i,m] of batch.entries())if(results[i]==='gone'){const key=keyOf({me:m.teacher,sid:m.sid}),row=await storage.get(key);if(row)await storage.put(key,{...row,chats:row.chats.filter(c=>c!==m.chat)})}
  const rest=(await storage.get('remind-out')||[]).filter(m=>!finished.has(id(m)));await storage.put('remind-out',rest);
  await schedule(storage,state,await storage.get('remind-plan')||emptyPlan,finished.size===batch.length?1000:MINUTE);
 });
 for(const [i,m] of batch.entries())if(results[i]==='gone')await inside(env,chatObject(m.chat),'remind-chat-drop',{subject,...(m.teacher?{me:true}:{sid:m.sid})});
 return true;
}
