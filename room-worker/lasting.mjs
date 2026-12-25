// A lasting board: one room per pupil or group that never expires, opened by one permanent code.
// The teacher's own storage object maps an opaque id from their private list to the room.
// Names from that list never reach the server.
export const LASTING_ACTIONS=['lasting-open','lasting-delete'];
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
 if(!validSid(d.sid))return err('Invalid board identifier');
 const read=await inside(account(teacher),'lasting-row-read',{sid:d.sid});if(!read.ok)return read;
 let {row}=await read.json();
 if(d.action==='lasting-delete')return row?remove(teacher,row,{inside,codeInside}):json({deleted:true});
 if(!row){
  const denied=await authorize();if(denied)return denied;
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

/* ---------- Inside the teacher's storage object ---------- */
export async function lastingStorage(storage,action,d){
 const key='board:'+d.sid;
 if(action==='lasting-row-read')return json({row:await storage.get(key)||null});
 if(action==='lasting-row-list')return json({rows:[...(await storage.list({prefix:'board:'})).values()]});
 if(action==='lasting-row-delete'){await storage.delete(key);return json({deleted:true})}
 const old=await storage.get(key);
 if(action==='lasting-row-add'){
  if(old)return json({row:old});
  if((await storage.list({prefix:'board:'})).size>=MAX_BOARDS)return err('Lasting board limit',429);
 }else if(!old)return err('Board unavailable',404);
 const row={sid:d.sid,room:d.room,token:d.token,invite:d.invite,code:d.code,revoke:d.revoke};
 await storage.put(key,row);return json({row});
}
