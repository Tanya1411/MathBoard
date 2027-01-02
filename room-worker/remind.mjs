// Telegram reminders. One storage object per teacher holds the coming lesson times and connected chats,
// one per personal link and one per chat. Pupils are random ids from the teacher's private list: a name
// arrives only if the teacher asks for names in their own messages, and a debt is passed on, never stored.
// A pupil may ask to move a lesson. The teacher answers in Telegram or on the board; the schedule itself lives
// with the teacher, so an accepted move waits here until their browser has written it down.
// Parents have a link of their own: it brings only the teacher's summary of a lesson. The text is passed on, never
// stored; the server keeps the time of the last lesson that was summed up.
// A few days after homework with mistakes the pupil gets similar tasks; until then only the kinds of tasks are kept.
// If the teacher wants it, the bot sends a few flash cards every day to those who confuse formulas.
import {homeworkAgain} from './homework.mjs';
import {AGAIN_DAYS,AGAIN_HOUR,againTasks,againTitle,withGrade} from './again.mjs';
import {cardsToday} from './cards.mjs';
export const REMIND_ACTIONS=['remind-read','remind-set','remind-plan','remind-link','remind-unlink','remind-pay','remind-homework','remind-summary','remind-off','remind-answer','remind-moved'];
export const remindBodyLimit=action=>action==='remind-plan'?90000:action==='remind-summary'?8000:2048;
const MINUTE=60000,HOUR=60*MINUTE,LEADS=[1440,180,60,15];
const MAX_LINKS=300,MAX_CHATS=40,MAX_LESSONS=1500,MAX_TEACHERS=30,HOURLY=300,BATCH=40;
const MAX_MOVES=100,HOURLY_ASKS=10,MAX_WAITING=300,MAX_TRIES=5,MOVE_DAYS=14,AGAIN_BATCH=10,CARDS_BATCH=20,FIRST_START=8*60,LAST_START=21*60,START_STEP=30;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const validMove=v=>typeof v==='string'&&/^[a-f0-9]{16}$/.test(v);
const validSid=v=>typeof v==='string'&&/^[A-Za-z0-9][\w-]{0,63}$/.test(v);
const whole=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const line=(v,max)=>typeof v==='string'?v.normalize('NFC').replace(/\s+/g,' ').trim().slice(0,max):'';
// What the teacher has typed keeps its lines, but no more than one empty line in a row.
const prose=(v,max)=>typeof v==='string'?v.normalize('NFC').replace(/\r\n?/g,'\n').replace(/[^\S\n]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,max):'';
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
 const d=await telegram(env,'setWebhook',{url,secret_token:await hookSecret(env),allowed_updates:['message','callback_query'],max_connections:10});
 if(d.ok)hooked=mark;return d.ok===true;
}
const keyboard=rows=>({reply_markup:{inline_keyboard:rows}});
async function send(env,chat,text,extra={}){
 const d=await telegram(env,'sendMessage',{chat_id:chat,text,link_preview_options:{is_disabled:true},...extra});
 if(d.ok)return 'sent';
 return d.error_code===403||d.error_code===400&&/chat not found|deactivated/i.test(d.description||'')?'gone':'retry';
}

/* ---------- Texts ---------- */
const MONTHS=['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
const WEEKDAYS=['нд','пн','вт','ср','чт','пт','сб'];
let clock={zone:'',format:null};
function local(at,zone){
 if(clock.zone!==zone)clock={zone,format:new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})};
 const p=Object.fromEntries(clock.format.formatToParts(new Date(at)).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,date:Number(p.day)+' '+MONTHS[p.month-1],time:p.hour+':'+p.minute};
}
export function whenText(at,now,zone){
 const l=local(at,zone),today=local(now,zone).day,tomorrow=new Date(Date.parse(today+'T00:00:00Z')+24*HOUR).toISOString().slice(0,10);
 return (l.day===today?'сьогодні':l.day===tomorrow?'завтра, '+l.date+',':l.date)+' '+(l.time.startsWith('11:')?'об ':'о ')+l.time;
}
// The mark tells later whose mistakes these are. In messages to a group every chat has a mark of its own.
const homeworkURL=(env,id,mark='')=>siteOf(env)+'/homework.html'+(mark?'?u='+mark:'')+'#'+id;
function lessonText(m,env,now,board,mark){
 const head='⏰ Заняття '+whenText(m.at,now,m.zone)+' ('+m.min+' хв)';
 if(m.teacher)return head+(m.name?'\n'+m.name:'');
 return head+(board?'\nДошка: '+board:'')+(m.homework?'\n\n📝 Домашнє завдання «'+m.homework.title+'»: '+homeworkURL(env,m.homework.id,mark):'');
}

/* ---------- Requests of the teacher ---------- */
export async function remindRequest(d,env,teacher,hookURL){
 const action=d.action;
 if(action==='remind-read'){
  const bot=await botOf(env);
  if(!teacher)return json({bot});
  const own=await inside(env,account(teacher),action);if(!own.ok)return own;
  const data=await own.json();
  // Bots connected before buttons existed must start to deliver them too.
  if(data.active&&bot.name)await ensureHook(env,hookURL);
  return json({bot,...data});
 }
 if(!teacher)return err('Teacher sign-in required',401);
 const home=account(teacher);
 if(action==='remind-off')return await remindWipe(env,teacher)?json({off:true}):err('Reminders not removed',503);
 if(action==='remind-set'){
  if(!Array.isArray(d.leads)||!d.leads.length||!d.leads.every(x=>LEADS.includes(x))||typeof d.names!=='boolean'||[d.moves,d.again].some(x=>x!==undefined&&typeof x!=='boolean')||d.daily!==undefined&&d.daily!==0&&!whole(d.daily,7,21))return err('Invalid settings');
  return inside(env,home,action,{subject:teacher,leads:LEADS.filter(x=>d.leads.includes(x)),names:d.names,moves:d.moves,again:d.again,daily:d.daily});
 }
 if(action==='remind-plan'){const plan=cleanPlan(d);return plan?inside(env,home,action,{subject:teacher,...plan}):err('Invalid plan')}
 if(action==='remind-answer')return validMove(d.id)&&typeof d.yes==='boolean'?answerMove(env,teacher,d.id,d.yes):err('Invalid answer');
 if(action==='remind-moved')return Array.isArray(d.ids)&&d.ids.length<=20&&d.ids.every(validMove)?inside(env,home,action,{ids:d.ids}):err('Invalid moves');
 const me=d.me===true;if(!me&&!validSid(d.sid))return err('Invalid pupil');
 const parent=!me&&(action==='remind-summary'||d.parent===true&&['remind-link','remind-unlink'].includes(action)),target=me?{me}:{sid:d.sid,...(parent?{parent}:{})};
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
 let text,textFor=async()=>text;
 if(action==='remind-pay'){
  if(!whole(d.sum,1,1e7))return err('Invalid sum');
  text='💳 Нагадування про оплату занять: '+String(d.sum).replace(/\B(?=(\d{3})+$)/g,' ')+' ₴.\nЯкщо ви вже оплатили, напишіть викладачу.';
 }else if(action==='remind-summary'){
  text=prose(d.text,3500);if(!text||!whole(d.at,1,Date.now()/MINUTE+24*60))return err('Invalid summary');
 }else{
  const title=line(d.title,80);if(!title||!valid(d.id))return err('Invalid homework');
  textFor=async chat=>'📝 Домашнє завдання «'+title+'»: '+homeworkURL(env,d.id,await homeworkMark(teacher,d.sid,chat,d.solo===true));
 }
 const to=await inside(env,home,'remind-chats',{...target,...(action==='remind-homework'?{homework:{id:d.id,title:line(d.title,80),...(d.solo===true?{solo:true}:{})}}:{})});if(!to.ok)return to;
 const {chats}=await to.json(),results=await Promise.all(chats.map(async chat=>send(env,chat,await textFor(chat))));
 for(const [i,r] of results.entries())if(r==='gone')await leave(env,teacher,target,chats[i]);
 const told=results.filter(r=>r==='sent').length;
 if(parent&&told)await inside(env,home,'remind-told',{...target,at:d.at});
 return json({sent:told,failed:results.filter(r=>r==='retry').length});
}
// A pupil has handed in homework on their board. The teacher's list lends its name only if the teacher asked for names.
export async function remindHanded(env,subject,sid,{name,work,title,again}){
 const to=await inside(env,account(subject),'remind-chats',{me:true,about:sid});if(!to.ok)return;
 const {chats,listed}=await to.json(),who=listed&&listed!==name?name+' ('+listed+')':name;
 const text='✅ '+who+': домашнє здано'+(again?' ще раз':'')+'.\n'+[work,title].filter(Boolean).join(' · ')+'\n\nВідкрити: '+siteOf(env)+'/board → «Учні»';
 for(const chat of chats){
  let sent=await send(env,chat,text);if(sent==='retry')sent=await send(env,chat,text);
  if(sent==='gone')await leave(env,subject,{me:true},chat);
 }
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

/* ---------- Moving a lesson ---------- */
// Buttons carry at most 64 bytes, so a pupil is named by a mark that only the chats connected to them can resolve.
const markOf=async(subject,sid)=>(await digest('mathboard-move-v1:'+subject+':'+sid)).slice(0,12);
// One link serves a whole group, so there each chat stands for one pupil.
const chatMark=async(subject,sid,chat)=>'g'+(await digest('mathboard-chat-v1:'+subject+':'+sid+':'+chat)).slice(0,12);
const homeworkMark=(subject,sid,chat,solo)=>solo?markOf(subject,sid):chatMark(subject,sid,chat);
const moveButton=async(subject,sid,at,text='Попросити перенести')=>({text,callback_data:'a:'+await markOf(subject,sid)+':'+at});
const overlaps=(a,min,b,length)=>a<b+length&&b<a+min;
const shiftDay=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*24*HOUR).toISOString().slice(0,10);
// Clocks change at night, so one offset is right for all the hours that are offered.
function freeStarts(day,{lesson,busy,zone},now){
 const noon=Date.parse(day+'T12:00:00Z'),l=local(noon,zone),offset=(Date.parse(l.day+'T'+l.time+':00Z')-noon)/MINUTE,midnight=Date.parse(day+'T00:00:00Z')/MINUTE-offset,out=[];
 for(let t=FIRST_START;t<=LAST_START;t+=START_STEP){
  const at=midnight+t;
  if(at*MINUTE>now+30*MINUTE&&at!==lesson.at&&!busy.some(([start,min])=>overlaps(at,lesson.min,start,min)))out.push({at,time:String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')});
 }
 return out;
}
const rowsOf=(list,n)=>Array.from({length:Math.ceil(list.length/n)},(_,i)=>list.slice(i*n,i*n+n));
function dayChoice(mark,found,now){
 const {lesson,zone}=found,today=local(now,zone).day,near=shiftDay(local(lesson.at*MINUTE,zone).day,-7),first=near>today?near:today,days=[];
 for(let i=0;i<MOVE_DAYS;i++){
  const day=shiftDay(first,i);
  if(freeStarts(day,found,now).length)days.push({text:WEEKDAYS[new Date(day+'T00:00:00Z').getUTCDay()]+', '+day.slice(8)+'.'+day.slice(5,7),callback_data:'d:'+mark+':'+lesson.at+':'+day});
 }
 return {text:'Заняття '+whenText(lesson.at*MINUTE,now,zone)+'.\nНа який день його перенести?',...keyboard(rowsOf(days,3))};
}
function timeChoice(mark,found,day,now){
 const {lesson,zone}=found,times=freeStarts(day,found,now).map(x=>({text:x.time,callback_data:'t:'+mark+':'+lesson.at+':'+x.at}));
 return {text:'Заняття '+whenText(lesson.at*MINUTE,now,zone)+'.\n'+(times.length?'О котрій вам зручно '+Number(day.slice(8))+' '+MONTHS[day.slice(5,7)-1]+'?':'Цього дня вільного часу вже немає.'),
  ...keyboard([...rowsOf(times,4),[{text:'‹ Інший день',callback_data:'b:'+mark+':'+lesson.at}]])};
}
const moveText=(m,zone,now)=>'🔁 '+(m.name?m.name+': прохання':'Прохання')+' перенести заняття'+(m.sid!==m.gid?' групи':'')+'\nЗараз: '+whenText(m.at*MINUTE,now,zone)+'\nПросять: '+whenText(m.to*MINUTE,now,zone);
const GONE='Це прохання вже не діє: на нього відповіли або заняття змінилося.',CLASH='На цей час уже є інше заняття. Відповідь можна дати в розкладі MathBoard.';
// Tells everybody whose lesson it is. The answer itself is already stored.
async function answerMove(env,subject,id,yes){
 const res=await inside(env,account(subject),'remind-move-answer',{id,yes});if(!res.ok)return res;
 const {move,chats,zone}=await res.json(),now=Date.now(),was=whenText(move.at*MINUTE,now,zone),will=whenText(move.to*MINUTE,now,zone);
 const text=yes?'✅ Заняття перенесено.\nБуло: '+was+'\nТепер: '+will:'Викладач не може перенести заняття на цей час.\nЗаняття лишається: '+was+'.';
 const extra=yes?{}:keyboard([[await moveButton(subject,move.sid,move.at,'Запропонувати інший час')]]);
 const results=await Promise.all(chats.slice(0,BATCH).map(chat=>send(env,chat,text,extra)));
 return json({move,zone,sent:results.filter(r=>r==='sent').length});
}
// The lessons that this chat may ask to move, the nearest first.
async function comingLessons(env,chat,now){
 const {links:mine}=await (await inside(env,chatObject(chat),'remind-chat-list')).json(),found=[];
 for(const {subject,sid} of mine.filter(x=>!x.me&&!x.parent).slice(0,10)){
  const res=await inside(env,account(subject),'remind-lessons',{sid});if(!res.ok)continue;
  const {lessons,zone}=await res.json();
  for(const l of lessons)if(!found.some(x=>x.subject===subject&&x.gid===l.gid&&x.at===l.at))found.push({...l,subject,sid,zone});
 }
 return Promise.all(found.sort((a,b)=>a.at-b.at).slice(0,5).map(l=>moveButton(l.subject,l.sid,l.at,whenText(l.at*MINUTE,now,l.zone))));
}
async function pressed(env,q){
 const chat=q.message?.chat?.id,message=q.message?.message_id,now=Date.now();
 if(q.message?.chat?.type!=='private'||!whole(chat,1,Number.MAX_SAFE_INTEGER)||!whole(message,1,Number.MAX_SAFE_INTEGER)||typeof q.id!=='string'||typeof q.data!=='string')return new Response('',{status:200});
 // Without this the pressed button keeps spinning. The visible answer goes back with the response.
 const say=async(method,data,note='')=>{await telegram(env,'answerCallbackQuery',{callback_query_id:q.id,...(note?{text:note,show_alert:true}:{})});return method?Response.json({method,chat_id:chat,...(method==='editMessageText'?{message_id:message}:{}),...data}):new Response('',{status:200})};
 const {links:mine}=await (await inside(env,chatObject(chat),'remind-chat-list')).json();
 const reply=q.data.match(/^([yn]):([a-f0-9]{16})$/);
 if(reply){
  for(const {subject,me} of mine){
   if(!me)continue;
   const res=await answerMove(env,subject,reply[2],reply[1]==='y');
   if(res.status===409)return say('',{},CLASH);
   if(!res.ok)continue;
   const {move,zone,sent}=await res.json();
   return say('editMessageText',{text:moveText(move,zone,now)+'\n\n'+(reply[1]==='y'?'✅ Перенесено.':'Відмовлено.')+(sent?' Учневі повідомлено.':' Повідомити учня не вдалося, напишіть йому.')});
  }
  return say('editMessageText',{text:GONE});
 }
 const step=q.data.match(/^(?:([ab]):([a-f0-9]{12}):(\d{1,9})|(d):([a-f0-9]{12}):(\d{1,9}):(\d{4}-\d{2}-\d{2})|(t):([a-f0-9]{12}):(\d{1,9}):(\d{1,9}))$/);
 if(!step)return say('',{});
 const [kind,mark,at,value]=step.slice(1).filter(x=>x!==undefined);
 let who=null;for(const x of mine)if(!x.me&&!x.parent&&await markOf(x.subject,x.sid)===mark)who=x;
 const over='Це заняття вже не можна перенести тут: воно минуло або змінилося. Актуальні заняття: /move';
 if(!who)return say('sendMessage',{text:over});
 // The reminder stays as it is and the choice opens below it. Later steps replace each other.
 const method=kind==='a'?'sendMessage':'editMessageText';
 if(kind==='t'){
  const res=await inside(env,account(who.subject),'remind-move-ask',{sid:who.sid,at:Number(at),to:Number(value)});
  if(res.status===429)return say('',{},'Забагато прохань. Спробуйте за годину.');
  if(res.ok){
   const {move,zone,chats,name}=await res.json();
   const told=await Promise.all(chats.map(c=>send(env,c,moveText({...move,name},zone,now),keyboard([[{text:'Погодитись',callback_data:'y:'+move.id},{text:'Не можу',callback_data:'n:'+move.id}]]))));
   return say(method,{text:'Прохання надіслано'+(told.includes('sent')?'':'. Викладач побачить його в MathBoard')+'.\nЗараз: '+whenText(move.at*MINUTE,now,zone)+'\nПросите: '+whenText(move.to*MINUTE,now,zone)+'\n\nДоки викладач не відповів, заняття лишається на старому місці.'});
  }
 }
 const res=await inside(env,account(who.subject),'remind-lessons',{sid:who.sid,at:Number(at)});
 if(!res.ok)return say(method,{text:res.status===403?'Викладач не приймає такі прохання через бота. Напишіть йому.':over});
 const found=await res.json(),day=kind==='d'?value:kind==='t'?local(Number(value)*MINUTE,found.zone).day:'';
 if(day&&Number.isFinite(Date.parse(day+'T00:00:00Z')))return say(method,timeChoice(mark,found,day,now),kind==='t'?'Цей час щойно зайняли. Оберіть інший.':'');
 return say(method,dayChoice(mark,found,now));
}

/* ---------- Messages from Telegram ---------- */
export async function remindWebhook(req,env){
 const ok=new Response('',{status:200}),given=req.headers.get('X-Telegram-Bot-Api-Secret-Token')||'';
 if(req.method!=='POST'||!botToken(env)||await digest(given)!==await digest(await hookSecret(env)))return new Response('',{status:403});
 if(Number(req.headers.get('content-length')||0)>200000)return ok;
 let m;try{const update=JSON.parse(await req.text());if(update.callback_query)return await pressed(env,update.callback_query);m=update.message}catch(e){if(e instanceof SyntaxError)return ok;throw e}
 const chat=m?.chat?.id;if(m?.chat?.type!=='private'||!whole(chat,1,Number.MAX_SAFE_INTEGER)||typeof m.text!=='string')return ok;
 // Telegram carries out the answer to its own request, which saves a call.
 const reply=(text,extra={})=>Response.json({method:'sendMessage',chat_id:chat,text,...extra});
 const start=m.text.match(/^\/start ([a-f0-9]{64})$/);
 if(start){
  const link=await inside(env,linkObject(start[1]),'remind-link-read');if(!link.ok)return reply('Це посилання вже не діє. Попросіть у викладача нове.');
  const {subject,...target}=await link.json();
  // The list of the chat goes first: without it /stop could not find the teacher.
  const listed=await inside(env,chatObject(chat),'remind-chat-add',{subject,...target});if(!listed.ok)return reply('Забагато підключень. Надішліть /stop і відкрийте посилання ще раз.');
  const joined=await inside(env,account(subject),'remind-join',{...target,token:start[1],chat});
  if(!joined.ok)return reply(joined.status===429?'За цим посиланням уже підключено забагато людей.':'Це посилання вже не діє. Попросіть у викладача нове.');
  if(target.me)await inside(env,linkObject(start[1]),'remind-wipe');
  const {next,zone,moves}=await joined.json();
  if(target.parent)return reply('Готово! Після заняття викладач надсилатиме сюди підсумок: тему, що вийшло, що повторити й домашнє завдання.\nВимкнути: /stop');
  return reply((target.me?'Готово! Сюди приходитимуть нагадування про ваші заняття й звістки про здані домашні.':'Готово! Сюди приходитимуть нагадування про заняття, домашні завдання й оплату.')+(next?'\nНаступне заняття: '+whenText(next,Date.now(),zone)+'.':'')+'\n'+(!target.me&&moves?'\nПопросити перенести заняття: /move':'')+'\nВимкнути: /stop');
 }
 if(/^\/stop(@\w+)?$/.test(m.text.trim())){
  const {links}=await (await inside(env,chatObject(chat),'remind-chat-list')).json();
  for(const {subject,...target} of links)await inside(env,account(subject),'remind-leave',{...target,chat});
  await inside(env,chatObject(chat),'remind-wipe');
  return reply('Нагадування вимкнено. Щоб увімкнути їх знову, відкрийте посилання від викладача.');
 }
 // Whatever a pupil writes, the bot can offer only this.
 const coming=await comingLessons(env,chat,Date.now());
 if(coming.length)return reply('Повідомлень тут ніхто не читає. Але можна попросити викладача перенести заняття. Яке саме?',keyboard(coming.map(b=>[b])));
 return reply('Цей бот лише нагадує про заняття. Щоб підключитися, відкрийте посилання від викладача. Вимкнути нагадування: /stop');
}

/* ---------- Inside a storage object ---------- */
// A row of the plan belongs to a pupil or a group; the row of a member also points at the group.
const ownerOf=(plan,l)=>plan.sids[l[3]??l[0]];
// Moves the teacher has agreed to stay in force while the schedule from an older browser tab does not know them.
function withMoves(plan,moves){
 for(const m of moves)if(m.yes)plan.lessons=plan.lessons.map(l=>l[1]===m.at&&ownerOf(plan,l)===m.gid?[l[0],m.to,...l.slice(2)]:l);
 return plan;
}
const busyFor=(plan,gid,at)=>plan.lessons.filter(l=>l.length===3&&!(l[1]===at&&ownerOf(plan,l)===gid)).map(l=>[l[1],l[2]]);
const readMoves=async(storage,now)=>(await storage.get('remind-moves')||[]).filter(m=>m.yes?m.to*MINUTE>now-60*24*HOUR:Math.min(m.at,m.to)*MINUTE>now);
async function moveStorage(storage,action,d,now){
 const state=await storage.get('remind'),plan=await storage.get('remind-plan')||emptyPlan,moves=await readMoves(storage,now);
 if(action==='remind-moved'){await storage.put('remind-moves',moves.filter(m=>!m.yes||!d.ids.includes(m.id)));return json({saved:true})}
 if(action==='remind-move-answer'){
  const move=moves.find(m=>m.id===d.id&&!m.yes),lesson=move&&plan.lessons.find(l=>l[1]===move.at&&ownerOf(plan,l)===move.gid);
  if(!state||!lesson)return err('Request unavailable',404);
  if(d.yes&&busyFor(plan,move.gid,move.at).some(([start,min])=>overlaps(move.to,lesson[2],start,min)))return err('Time is taken',409);
  const all=await links(storage),told=d.yes?plan.lessons.filter(l=>l[1]===move.at&&ownerOf(plan,l)===move.gid).map(l=>plan.sids[l[0]]):[move.sid];
  const chats=[...new Set([...told,move.sid].flatMap(sid=>all.get(sid)?.chats||[]))],rest=moves.filter(m=>m!==move&&!(d.yes&&!m.yes&&m.gid===move.gid&&m.at===move.at));
  // Accepted moves are kept in the order of the answers, because one may start where another ended.
  if(d.yes)rest.push({...move,yes:true});
  await storage.put('remind-moves',rest);
  if(d.yes){
   const next=withMoves({...plan,mark:''},[{...move,yes:true}]);
   const out=(await storage.get('remind-out')||[]).filter(m=>!(m.at===move.at*MINUTE&&(m.board||m.sid)===move.gid));
   await storage.put({'remind-plan':next,'remind-out':out});await schedule(storage,state,next);
  }
  return json({move:{...move,...(state.names&&plan.names[move.sid]?{name:plan.names[move.sid]}:{})},chats,zone:plan.zone});
 }
 const row=await storage.get('link:'+d.sid);
 if(!state||!row)return err('Not connected',404);
 if(state.moves===false)return err('Moves are off',403);
 const mine=plan.lessons.filter(l=>plan.sids[l[0]]===d.sid&&l[1]*MINUTE>now&&(d.at===undefined||l[1]===d.at)).sort((a,b)=>a[1]-b[1]);
 if(action==='remind-lessons'){
  if(d.at===undefined)return json({zone:plan.zone,lessons:mine.slice(0,5).map(l=>({at:l[1],gid:ownerOf(plan,l)}))});
  return mine.length?json({zone:plan.zone,lesson:{at:mine[0][1],min:mine[0][2]},busy:busyFor(plan,ownerOf(plan,mine[0]),mine[0][1])}):err('Lesson unavailable',404);
 }
 // remind-move-ask
 if(!mine.length)return err('Lesson unavailable',404);
 const gid=ownerOf(plan,mine[0]),min=mine[0][2],hour=Math.floor(now/HOUR),asked=row.asks?.hour===hour?row.asks.n:0;
 if(asked>=HOURLY_ASKS)return err('Too many requests',429);
 if(!whole(d.to,1,now/MINUTE+100*24*60)||d.to*MINUTE<=now||d.to===d.at||busyFor(plan,gid,d.at).some(([start,length])=>overlaps(d.to,min,start,length)))return err('Time is taken',409);
 const move={id:random().slice(0,16),sid:d.sid,gid,at:d.at,to:d.to},rest=moves.filter(m=>m.yes||m.sid!==d.sid||m.at!==d.at);
 if(rest.length>=MAX_MOVES)return err('Too many requests',429);
 await storage.put({'remind-moves':[...rest,move],['link:'+d.sid]:{...row,asks:{hour,n:asked+1}}});
 return json({move,zone:plan.zone,chats:(await storage.get('me'))?.chats||[],...(state.names&&plan.names[d.sid]?{name:plan.names[d.sid]}:{})});
}
const fresh=subject=>({subject,leads:[1440,60],names:false,cursor:Date.now()});
const whoOf=d=>d.me?{me:true}:{sid:d.sid,...(d.parent?{parent:true}:{})};
const keyOf=d=>d.me?'me':(d.parent?'parent:':'link:')+d.sid;
const links=async(storage,prefix='link:')=>new Map([...await storage.list({prefix})].map(([k,v])=>[k.slice(prefix.length),v]));
const emptyPlan={zone:'Europe/Kyiv',mark:'',sids:[],lessons:[],names:{}};
function nextFire(state,plan){let next=0;for(const [,at] of plan.lessons)for(const lead of state.leads){const t=(at-lead)*MINUTE;if(t>state.cursor&&(!next||t<next))next=t}return next}
// Messages that Telegram has not taken yet are tried again, whatever the teacher changes meanwhile.
async function schedule(storage,state,plan,retry=MINUTE){
 const next=nextFire(state,plan),soon=(await storage.get('remind-out'))?.length?Date.now()+retry:0,again=[...await storage.get('remind-again')||[],...await storage.get('remind-cards')||[]].map(x=>x.at);
 if(state.daily)again.push(state.dailyAt);
 const at=Math.min(next||Infinity,soon||Infinity,...again);
 if(at<Infinity)await storage.setAlarm(at);else await storage.deleteAlarm();
}
export async function remindStorage(storage,action,d){
 if(action==='remind-wipe'){await storage.deleteAll();await storage.deleteAlarm();return json({deleted:true})}
 // A personal link.
 if(action==='remind-link-store'){await storage.put('remind-link',{subject:d.subject,...whoOf(d)});return json({saved:true})}
 if(action==='remind-link-read'){const link=await storage.get('remind-link');return link?json(link):err('Link invalid',404)}
 // A Telegram chat: which teachers write to it.
 if(action.startsWith('remind-chat-')){
  const all=await storage.get('remind-chat')||[],same=x=>x.subject===d.subject&&(d.me?x.me:x.sid===d.sid&&!!x.parent===!!d.parent);
  if(action==='remind-chat-list')return json({links:all});
  const rest=all.filter(x=>!same(x));
  if(action==='remind-chat-add'){if(rest.length>=MAX_TEACHERS)return err('Too many links',429);rest.push({subject:d.subject,...whoOf(d)})}
  if(rest.length)await storage.put('remind-chat',rest);else await storage.deleteAll();
  return json({saved:true});
 }
 // The teacher's own object.
 const now=Date.now(),state=await storage.get('remind'),key=keyOf(d);
 if(action==='remind-read'){
  if(!state)return json({active:false,leads:fresh('').leads,names:false,moves:true,again:true,daily:0,me:false,links:{},parents:{},requests:[],mark:''});
  const plan=await storage.get('remind-plan')||emptyPlan,me=await storage.get('me');
  return json({active:true,leads:state.leads,names:state.names,moves:state.moves!==false,again:state.again!==false,daily:state.daily||0,requests:await readMoves(storage,now),me:!!me?.chats.length,links:Object.fromEntries([...await links(storage)].map(([sid,l])=>[sid,l.chats.length])),parents:Object.fromEntries([...await links(storage,'parent:')].map(([sid,l])=>[sid,{n:l.chats.length,told:l.told||0}])),mark:plan.mark});
 }
 if(['remind-lessons','remind-move-ask','remind-move-answer','remind-moved'].includes(action))return moveStorage(storage,action,d,now);
 if(action==='remind-again')return againStore(storage,state,d,now);
 if(action==='remind-targets')return json({targets:[...(await storage.get('me')?[{me:true}]:[]),...[...(await links(storage)).keys()].map(sid=>({sid})),...[...(await links(storage,'parent:')).keys()].map(sid=>({sid,parent:true}))]});
 if(action==='remind-set'){
  const next={...state||fresh(d.subject),leads:d.leads,names:d.names,...(d.moves===undefined?{}:{moves:d.moves}),...(d.again===undefined?{}:{again:d.again})},plan=await storage.get('remind-plan')||emptyPlan;
  if(!d.names)plan.names={};
  // Zero means off. An unchanged hour keeps its moment, which the alarm may be just about to handle.
  if(d.daily!==undefined&&d.daily!==(state?.daily||0)){next.daily=d.daily;next.dailyAt=nextAt(now,plan.zone,d.daily);if(!d.daily)await storage.delete('remind-cards')}
  if(next.again===false)await storage.delete('remind-again');
  await storage.put({remind:next,'remind-plan':plan});await schedule(storage,next,plan);return json({saved:true});
 }
 if(action==='remind-plan'){
  if(!state)return err('Reminders are off',409);
  const moves=await readMoves(storage,now),plan=withMoves({zone:d.zone,mark:d.mark,sids:d.sids,lessons:d.lessons,names:state.names?d.names:{}},moves);
  plan.lessons=plan.lessons.filter(l=>l[1]*MINUTE>now);
  // A request is over once the teacher has changed the lesson by hand.
  if(moves.length)await storage.put('remind-moves',moves.filter(m=>m.yes||plan.lessons.some(l=>l[1]===m.at&&plan.sids[l[0]]===m.sid&&ownerOf(plan,l)===m.gid)));
  // A new schedule never brings back moments that have passed, except those the alarm is just about to handle.
  const next={...state,cursor:Math.max(state.cursor,now-2*MINUTE)};
  if(next.daily&&plan.zone!==(await storage.get('remind-plan'))?.zone)next.dailyAt=nextAt(now,plan.zone,next.daily);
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
  if((await links(storage,d.parent?'parent:':'link:')).size>=MAX_LINKS)return err('Link limit',429);
  const row={token:random(),chats:[]};await storage.put(key,row);return json({token:row.token});
 }
 const row=await storage.get(key);
 if(action==='remind-unlink'){
  const moves=d.me||d.parent?[]:await readMoves(storage,now);
  if(moves.some(m=>!m.yes&&m.sid===d.sid))await storage.put('remind-moves',moves.filter(m=>m.yes||m.sid!==d.sid));
  const waiting=await storage.get('remind-again');if(!d.me&&!d.parent&&waiting)await storage.put('remind-again',waiting.filter(x=>x.sid!==d.sid));
  await storage.delete(key);return json({token:row?.token||'',chats:row?.chats||[]})}
 if(action==='remind-leave'){if(row)await storage.put(key,{...row,chats:row.chats.filter(c=>c!==d.chat)});return json({saved:true})}
 if(!state||!row)return err('Not connected',404);
 if(action==='remind-told'){await storage.put(key,{...row,told:Math.max(row.told||0,d.at)});return json({saved:true})}
 if(action==='remind-join'){
  if(row.token!==d.token||row.until&&now>row.until)return err('Link invalid',404);
  // The teacher has one chat; a pupil's link also serves the parents or the whole group.
  const chats=d.me?[d.chat]:[...row.chats.filter(c=>c!==d.chat),d.chat];if(chats.length>MAX_CHATS)return err('Too many chats',429);
  await storage.put(key,{...row,chats,...(d.me?{token:'',until:0}:{})});
  const plan=await storage.get('remind-plan')||emptyPlan,mine=plan.lessons.filter(l=>(d.me||plan.sids[l[0]]===d.sid)&&l[1]*MINUTE>now).map(l=>l[1]);
  return json({next:mine.length?Math.min(...mine)*MINUTE:0,zone:plan.zone,moves:state.moves!==false});
 }
 if(action==='remind-chats'){
  const hour=Math.floor(now/HOUR),used=state.hour===hour?state.used:0;
  if(used+row.chats.length>HOURLY)return err('Too many messages',429);
  await storage.put('remind',{...state,hour,used:used+row.chats.length});
  if(d.homework)await storage.put(key,{...row,homework:{...d.homework,at:now}});
  const listed=d.about&&state.names&&(await storage.get('remind-plan'))?.names?.[d.about];
  return json({chats:row.chats,...(listed?{listed}:{})});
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
    const extra=homework?{homework:{id:homework.id,title:homework.title,sid,...(homework.solo?{solo:true}:{})}}:{};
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
/* ---------- Mistakes that come back ---------- */
// The evening some days later, by the teacher's clock.
const againAt=(now,zone)=>momentOf(shiftDay(local(now,zone).day,AGAIN_DAYS),AGAIN_HOUR,zone);
function momentOf(day,hour,zone){
 const noon=Date.parse(day+'T12:00:00Z'),l=local(noon,zone);
 return noon-(Date.parse(l.day+'T'+l.time+':00Z')-Date.parse(day+'T'+String(hour).padStart(2,'0')+':00:00Z'));
}
function nextAt(now,zone,hour){const day=local(now,zone).day,at=momentOf(day,hour,zone);return at>now?at:momentOf(shiftDay(day,1),hour,zone)}
async function againStore(storage,state,d,now){
 const waiting=await storage.get('remind-again')||[],save=async list=>{await storage.put('remind-again',list);await schedule(storage,state,await storage.get('remind-plan')||emptyPlan)};
 if(!state)return json({at:0});
 if(d.drop){if(waiting.some(x=>d.drop.includes(x.id)))await save(waiting.filter(x=>!d.drop.includes(x.id)));return json({at:0})}
 const all=await links(storage);let sid=d.sid,chat;
 if(d.from?.startsWith('g')){for(const [key,l] of all)for(const c of l.chats)if(await chatMark(state.subject,key,c)===d.from){sid=key;chat=c}}
 else if(d.from)for(const key of all.keys())if(await markOf(state.subject,key)===d.from)sid=key;
 // The same work is returned once, whatever is changed in it afterwards.
 const plan=await storage.get('remind-plan')||emptyPlan,group=!chat&&plan.lessons.some(l=>l[3]!==undefined&&plan.sids[l[3]]===sid);
 const row=all.get(sid),old=waiting.find(x=>x.id===d.id),rest=waiting.filter(x=>x!==old);
 if(state.again===false||!row?.chats.length||row.returned?.includes(d.id)||old?.made||group)return json({at:0});
 const miss=d.graded?withGrade(old?.miss||[],d.miss,d.graded):d.miss;
 if(!miss.length||rest.length>=MAX_WAITING){if(old)await save(rest);return json({at:0})}
 const at=old?.at||againAt(now,plan.zone);
 await save([...rest,{id:d.id,sid,...(chat?{chat}:{}),miss,at}]);return json({at});
}
async function againAlarm(storage,env,lock){
 const plan=async()=>await storage.get('remind-plan')||emptyPlan;
 // Every attempt is counted and the next one planned before anything is sent.
 const due=await lock(async()=>{
  const state=await storage.get('remind'),now=Date.now(),waiting=await storage.get('remind-again')||[];
  if(!state||!waiting.some(x=>x.at<=now))return [];
  const all=await links(storage),groups=new Map(),keep=[];
  for(const x of waiting){
   const key=[x.sid,x.chat||'',x.made?.id||''].join();
   // A whole group may be due at the same minute: the others go with the next alarm, which comes at once.
   if(x.at>now||!groups.has(key)&&groups.size>=AGAIN_BATCH){keep.push(x);continue}
   const chats=(all.get(x.sid)?.chats||[]).filter(c=>!x.chat||c===x.chat),tries=(x.tries||0)+1;if(!chats.length||tries>MAX_TRIES)continue;
   // All the mistakes that a pupil has collected by now make one message.
   const g=groups.get(key)||{subject:state.subject,sid:x.sid,chat:x.chat,chats,made:x.made,ids:[],miss:[]};groups.set(key,g);
   g.ids.push(x.id);g.miss.push(...x.miss);keep.push({...x,tries,at:now+10*MINUTE});
  }
  await storage.put('remind-again',keep);await schedule(storage,state,await plan());return [...groups.values()];
 });
 for(const g of due){
  if(!g.made){
   const tasks=againTasks(g.miss);if(tasks.length)g.made=await homeworkAgain(env,g.subject,{title:againTitle(tasks),tasks});
   if(!g.made&&tasks.length)continue;
   // A later attempt sends the same tasks.
   if(g.made)await lock(async()=>storage.put('remind-again',(await storage.get('remind-again')||[]).map(x=>g.ids.includes(x.id)?{...x,made:g.made}:x)));
  }
  let results=[];
  if(g.made){
   const text='🔁 Час повторити: '+g.made.count+' задачі, схожі на ті, де були помилки.\n'+homeworkURL(env,g.made.id,await homeworkMark(g.subject,g.sid,g.chat,!g.chat));
   results=await Promise.all(g.chats.map(chat=>send(env,chat,text)));
   if(results.length&&results.every(r=>r==='retry'))continue;
  }
  const gone=g.chats.filter((_,i)=>results[i]==='gone');
  await lock(async()=>{
   const state=await storage.get('remind'),key='link:'+g.sid,row=await storage.get(key);if(!state)return;
   if(row)await storage.put(key,{...row,chats:row.chats.filter(c=>!gone.includes(c)),returned:[...row.returned||[],...g.ids].slice(-300)});
   await storage.put('remind-again',(await storage.get('remind-again')||[]).filter(x=>!g.ids.includes(x.id)));await schedule(storage,state,await plan());
  });
  for(const chat of gone)await inside(env,chatObject(chat),'remind-chat-drop',{subject:g.subject,sid:g.sid});
 }
}
/* ---------- Flash cards of the day ---------- */
// The link of a group serves many pupils, but the progress behind it is of one: groups get nothing here.
async function cardsAlarm(storage,env,lock){
 // As with mistakes, every attempt is counted and the next one planned before anything is sent.
 const due=await lock(async()=>{
  let state=await storage.get('remind'),queue=await storage.get('remind-cards')||[];const now=Date.now();if(!state?.daily)return [];
  const plan=await storage.get('remind-plan')||emptyPlan,all=await links(storage);
  if(state.dailyAt<=now){
   const groups=new Set(plan.lessons.filter(l=>l[3]!==undefined).map(l=>plan.sids[l[3]]));
   queue=[...all].filter(([sid])=>!groups.has(sid)).flatMap(([sid,l])=>l.chats.map(chat=>({sid,chat,at:now,tries:0})));
   state={...state,dailyAt:nextAt(now,plan.zone,state.daily)};
  }else if(!queue.some(x=>x.at<=now))return [];
  const batch=[],keep=[];
  for(const x of queue){
   if(x.at>now||batch.length>=CARDS_BATCH){keep.push(x);continue}
   if(x.tries>=MAX_TRIES||!all.get(x.sid)?.chats.includes(x.chat))continue;
   batch.push(x);keep.push({...x,tries:x.tries+1,at:now+10*MINUTE});
  }
  await storage.put({remind:state,'remind-cards':keep});await schedule(storage,state,plan);
  return batch.map(x=>({...x,subject:state.subject}));
 });
 if(!due.length)return;
 const found=new Map();
 await Promise.all([...new Set(due.map(x=>x.sid))].map(async sid=>{try{found.set(sid,await cardsToday(due[0].subject,sid,(id,action,data)=>inside(env,id,action,data)))}catch{}}));
 const since=Math.floor(Date.now()/MINUTE),results=await Promise.all(due.map(async x=>{
  if(!found.has(x.sid))return 'retry';const today=found.get(x.sid);if(!today)return 'nothing';
  const n=today.count,word=n===1?'картка':n<5?'картки':'карток';
  return send(env,x.chat,'🃏 '+n+' '+word+' на сьогодні. Спершу формули, у яких були помилки.\n'+siteOf(env)+'/kartky.html#u='+today.key+'&day='+since);
 }));
 const is=(x,y)=>x.sid===y.sid&&x.chat===y.chat,finished=due.filter((_,i)=>results[i]!=='retry'),gone=due.filter((_,i)=>results[i]==='gone');
 await lock(async()=>{
  const state=await storage.get('remind');if(!state)return;
  for(const x of gone){const row=await storage.get('link:'+x.sid);if(row)await storage.put('link:'+x.sid,{...row,chats:row.chats.filter(c=>c!==x.chat)})}
  const rest=(await storage.get('remind-cards')||[]).filter(x=>!finished.some(y=>is(x,y)));
  if(rest.length)await storage.put('remind-cards',rest);else await storage.delete('remind-cards');
  await schedule(storage,state,await storage.get('remind-plan')||emptyPlan);
 });
 for(const x of gone)await inside(env,chatObject(x.chat),'remind-chat-drop',{subject:x.subject,sid:x.sid});
}
export async function remindAlarm(storage,env,lock){
 if(!await lessonAlarm(storage,env,lock))return false;
 await againAlarm(storage,env,lock);await cardsAlarm(storage,env,lock);return true;
}
// Sending happens outside of the lock, because Telegram may answer slowly.
async function lessonAlarm(storage,env,lock){
 if(!await storage.get('remind'))return false;
 const batch=await lock(async()=>{const state=await storage.get('remind');return state?(await collect(storage,state,Date.now())).slice(0,BATCH):[]});
 if(!batch.length)return true;
 const {subject}=await storage.get('remind')||{},boards=new Map();
 for(const sid of new Set(batch.filter(m=>!m.teacher).map(m=>m.board||m.sid))){
  try{const {row}=await (await inside(env,'lasting-boards:'+subject,'lasting-row-read',{sid})).json();if(row?.code)boards.set(sid,siteOf(env)+'/#'+row.code)}catch{}
 }
 const movable=(await storage.get('remind'))?.moves!==false;
 const markups=await Promise.all(batch.map(async m=>m.teacher||!movable?{}:keyboard([[await moveButton(subject,m.sid,m.at/MINUTE)]])));
 const results=await Promise.all(batch.map(async(m,i)=>send(env,m.chat,lessonText(m,env,Date.now(),boards.get(m.board||m.sid),m.homework?await homeworkMark(subject,m.homework.sid||m.sid,m.chat,m.homework.solo):''),markups[i])));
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
