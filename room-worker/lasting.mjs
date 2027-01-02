// A lasting board: one room per pupil or group that never expires, opened by one permanent code.
// The teacher's own storage object maps an opaque id from their private list to the room.
// Names from that list never reach the server. The link alone opens nothing: every person signs in with
// Google, or gives a name without it, and the teacher lets each of them in once.
import {handedDrop,handedRequest,handedStorage} from './handed.mjs';
export const LASTING_ACTIONS=['lasting-open','lasting-delete','lasting-join','lasting-handed','lasting-handed-seen','lasting-handed-photo'];
// JSON-safe "never". Lasting rooms and codes must not schedule an expiry alarm.
export const PERMANENT=253402300799000;
export const BLANK_BOARD=JSON.stringify({pi:0,pages:[[]],imgs:{}});
const MAX_BOARDS=150;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const validSid=v=>typeof v==='string'&&/^[A-Za-z0-9][\w-]{0,63}$/.test(v);
const account=subject=>'lasting-boards:'+subject;

// `inside(id,action,data)` calls a storage object; `codeInside(code,action,data)` the object of a code.
// `make` supplies secrets, `authorize` spends the teacher's hourly creation budget.
export async function lastingRequest(d,teacher,{inside,codeInside,make,authorize}){
 if(!teacher)return err('Teacher sign-in required',401);
 if(d.action.startsWith('lasting-handed'))return handedRequest(d,teacher,inside);
 if(!validSid(d.sid))return err('Invalid board identifier');
 const read=await inside(account(teacher),'lasting-row-read',{sid:d.sid});if(!read.ok)return read;
 let {row}=await read.json();
 if(d.action==='lasting-delete')return row?remove(teacher,row,{inside,codeInside}):json({deleted:true});
 if(!row){
  const denied=await authorize(teacher);if(denied)return denied;
  // The list goes first. Two devices opening at once both receive the row that was saved.
  const saved=await inside(account(teacher),'lasting-row-add',{sid:d.sid,room:make.secret(),token:make.secret(),...invitation(make)});
  if(!saved.ok)return saved;
  row=(await saved.json()).row;
 }
 // Repeating this on every opening also completes a creation or a link change that was interrupted.
 const ready=await ensure(teacher,row,{inside,codeInside});if(!ready.ok)return ready;
 return json({room:row.room,token:row.token,invite:row.invite,code:row.code,role:'owner',kind:'standard',permanent:true,expires:PERMANENT});
}
const invitation=make=>({invite:make.secret(),code:make.code(),revoke:make.secret()});
async function ensure(subject,row,{inside,codeInside}){
 const room=await inside(row.room,'lasting-store',{id:row.room,token:row.token,invite:row.invite,subject,sid:row.sid});if(!room.ok)return room;
 return codeInside(row.code,'code-store',{entries:[{room:row.room,invite:row.invite,expires:PERMANENT}],expires:PERMANENT,permanent:true,openView:true,revoke:row.revoke});
}
// The row changes first: from that moment the next opening can only finish the change.
export async function lastingRenew(subject,sid,{inside,codeInside,make}){
 const read=await inside(account(subject),'lasting-row-read',{sid});if(!read.ok)return read;
 const {row}=await read.json();if(!row)return err('Board unavailable',404);
 const next={...row,...invitation(make)};
 const saved=await inside(account(subject),'lasting-row-set',next);if(!saved.ok)return saved;
 const ready=await ensure(subject,next,{inside,codeInside});if(!ready.ok)return ready;
 await codeInside(row.code,'code-remove',{revoke:row.revoke});
 return json({invite:next.invite,code:next.code});
}
async function remove(subject,row,{inside,codeInside}){
 const closed=await inside(row.room,'close',{token:row.token,lasting:true});
 if(!closed.ok&&closed.status!==410)return closed;
 await codeInside(row.code,'code-remove',{revoke:row.revoke});
 return inside(account(subject),'lasting-row-delete',{sid:row.sid});
}
// Everything a teacher stored is removed together with the account.
export async function lastingWipe(subject,tools){
 const list=await tools.inside(account(subject),'lasting-row-list',{});if(!list.ok)return false;
 for(const row of (await list.json()).rows)if(!(await remove(subject,row,tools)).ok)return false;
 return true;
}

/* ---------- Inside the room ---------- */
const DAY=86400000,KEY_LIFE=90*DAY,ASK_LIFE=7*DAY,MAX_PEOPLE=60,MAX_ASKING=15,MAX_KEYS=5;
export const cleanName=v=>typeof v==='string'?v.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} .’ʼ'–-]/gu,' ').replace(/^[^\p{L}\p{N}]+/u,'').replace(/ +/g,' ').trim().slice(0,24).trim():'';
// Finds or registers the person behind a request. A device key replaces a new sign-in for 90 days after the last visit.
export async function lastingPerson(s,d,now,{random,hash}){
 s.people=(s.people||[]).filter(p=>p.approved||now-p.at<ASK_LIFE);
 for(const p of s.people)p.keys=p.keys.filter(k=>k.until>now);
 if(d.key!==undefined){
  const mark=typeof d.key==='string'?await hash(d.key):'';
  for(const person of s.people){const k=person.keys.find(x=>x.hash===mark);if(k){k.until=now+KEY_LIFE;return {person,key:d.key}}}
 }
 const who=d.person,name=cleanName(who?.name);
 if(!who||!who.sub&&!name)return null;
 let person=who.sub&&s.people.find(p=>p.sub===who.sub);
 if(!person){
  if(s.people.length>=MAX_PEOPLE||s.people.filter(p=>!p.approved).length>=MAX_ASKING)return {full:true};
  // The address helps the teacher to recognise the person and is erased with their decision.
  person={id:random(),sub:who.sub||null,name:name||'Учень',email:who.sub?who.email||'':'',approved:who.sub===s.lasting.subject,role:'editor',at:now,keys:[]};
  s.people.push(person);
 }
 const key=random();person.keys=[...person.keys,{hash:await hash(key),until:now+KEY_LIFE}].slice(-MAX_KEYS);
 return {person,key};
}
// The teacher's decision about one member is remembered for the person, on every later lesson too.
export function lastingDecide(s,member,role){
 const person=s.people?.find(p=>p.id===member.person);if(!person)return;
 person.approved=true;person.role=role;person.email='';
 for(const m of s.members)if(m.person===person.id)m.role=role;
}
// Writing allowed to one pupil while only the teacher writes belongs to the person: a new sign-in gives a new seat,
// not a new decision. It lasts until the teacher takes it back or chooses who writes anew.
export function lastingWriting(s,member){
 const person=s.people?.find(p=>p.id===member.person);if(!person)return;
 for(const x of [person,...s.members.filter(m=>m.person===person.id)]){
  if(member.writeDuring)x.writeDuring=member.writeDuring;else delete x.writeDuring;
 }
}
// Which entries of the teacher's list the people on the board of a group are. The teacher's page knows it by name; the room keeps
// only the random numbers of the entries.
export function lastingMatch(s,pairs){
 if(!Array.isArray(pairs)||pairs.length>MAX_PEOPLE||!pairs.every(x=>Array.isArray(x)&&x.length===2&&typeof x[0]==='string'&&(x[1]===''||validSid(x[1]))))return false;
 for(const [id,sid] of pairs){const p=s.people?.find(p=>p.id===id&&p.approved);if(p){if(sid)p.sid=sid;else delete p.sid}}
 return true;
}
export const lastingRow=(s,m)=>{const p=m.role==='pending'&&s.people?.find(x=>x.id===m.person);return p?{identity:p.sub?p.email||'акаунт Google':'без Google'}:{}};
export const lastingPeople=(s,mayWrite)=>({people:(s.people||[]).filter(p=>p.approved&&p.sub!==s.lasting.subject).map(p=>({id:p.id,name:p.name,google:!!p.sub,canEdit:mayWrite(s,p),...(p.sid?{sid:p.sid}:{})}))});

/* ---------- Inside the teacher's storage object ---------- */
export async function lastingStorage(storage,action,d){
 if(['lasting-row-handed','lasting-row-news','lasting-row-seen','lasting-row-photo'].includes(action))return handedStorage(storage,action,d);
 const key='board:'+d.sid;
 if(action==='lasting-row-read')return json({row:await storage.get(key)||null});
 if(action==='lasting-row-list')return json({rows:[...(await storage.list({prefix:'board:'})).values()]});
 if(action==='lasting-row-delete'){await storage.delete(key);await handedDrop(storage,d.sid);return json({deleted:true})}
 const old=await storage.get(key);
 if(action==='lasting-row-add'){
  if(old)return json({row:old});
  if((await storage.list({prefix:'board:'})).size>=MAX_BOARDS)return err('Lasting board limit',429);
 }else if(!old)return err('Board unavailable',404);
 const row={sid:d.sid,room:d.room,token:d.token,invite:d.invite,code:d.code,revoke:d.revoke};
 await storage.put(key,row);return json({row});
}
