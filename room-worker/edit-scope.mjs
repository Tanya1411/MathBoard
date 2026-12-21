// Server-side scope checks for a pupil's own work. Scope state is never supplied by a writer.
const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':isRecord(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const same=(a,b)=>stable(a)===stable(b);
const byId=pages=>new Map(pages.flatMap((page,i)=>page.map(o=>[o._id,{page:i,o}])));
const point=p=>isRecord(p)&&Object.keys(p).length===2&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=1e7&&Math.abs(p.y)<=1e7;
const color=v=>typeof v==='string'&&/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(v);
export function normalizeEditScope(input,pageCount){
 if(!isRecord(input)||!Number.isInteger(input.page)||input.page<0||input.page>=pageCount)return null;
 if(input.kind==='page')return {kind:'page',page:input.page,owned:[]};
 if(input.kind!=='zone'||!isRecord(input.rect))return null;
 const {x,y,w,h}=input.rect;
 if(![x,y,w,h].every(Number.isFinite)||Math.abs(x)>1e7||Math.abs(y)>1e7||w<10||h<10||w>1e6||h>1e6||Math.abs(x+w)>1e7||Math.abs(y+h)>1e7)return null;
 return {kind:'zone',page:input.page,rect:{x,y,w,h},owned:[]};
}
export function editScopeView(scope,own=false){
 if(!scope)return null;
 return {kind:scope.kind,page:scope.page,...(scope.rect?{rect:scope.rect}:{}),...(scope.invalid?{invalid:true}:{}),...(scope.taskId?{taskId:scope.taskId,taskTitle:scope.taskTitle,taskDone:scope.taskDone===true}:{}),...(own?{owned:scope.owned||[]}:{} )};
}
export function sameEditScope(a,b){return !!a&&!a.invalid&&!!b&&a.kind===b.kind&&a.page===b.page&&same(a.rect,b.rect)}
const inkKeys=new Set(['_id','type','color','size','pts','layerName','layerLocked','layerHidden']);
function inkInside(o,rect){
 if(!['pen','marker'].includes(o.type)||!Object.keys(o).every(k=>inkKeys.has(k))||!color(o.color)||
  !Number.isFinite(o.size)||o.size<=0||o.size>50||!Array.isArray(o.pts)||!o.pts.length||o.pts.length>10000||
  (o.layerName!==undefined&&(typeof o.layerName!=='string'||o.layerName.length>100))||
  ['layerLocked','layerHidden'].some(k=>o[k]!==undefined&&typeof o[k]!=='boolean'))return false;
 // This exactly conservatively bounds quadratic ink curves and round-capped strokes.
 const pad=(o.type==='marker'?o.size*3+10:o.size)/2+2;
 return o.pts.every(p=>point(p)&&p.x>=rect.x+pad&&p.x<=rect.x+rect.w-pad&&p.y>=rect.y+pad&&p.y<=rect.y+rect.h-pad);
}
const pageTypes=new Set(['pen','marker','text','formula','line','arrow','circle','ellipse','rect','sq','tri','eq','scal','rtri','par','rhomb','trap','rtrap','kite','pent','hex','oct','ngon','arc','angle']);
const references=new Set(['$id','graphId','mb86PlaneId','boardGroup','mb344Group','mb693GuideOwner','mb329Ref','otherId','iid','face','mb944','mbRoomKeepInk']);
function standalone(o){
 if(!pageTypes.has(o.type))return false;
 const todo=[o];
 while(todo.length){const v=todo.pop();if(!v||typeof v!=='object')continue;for(const [k,x] of Object.entries(v)){
  if(references.has(k)&&x!==null&&x!==false&&x!=='')return false;
  if(x&&typeof x==='object')todo.push(x);
 }}
 return true;
}
// Standalone work may become part of a teacher's construction later; never alter referenced work.
function linkedIds(objects){
 const ids=new Set(),todo=[...objects];
 while(todo.length){const v=todo.pop();if(!v||typeof v!=='object')continue;for(const [k,x] of Object.entries(v)){
  if(['$id','graphId','mb86PlaneId','otherId'].includes(k)){const n=Number(x);if(Number.isSafeInteger(n)&&n>0)ids.add(n)}
  if(x&&typeof x==='object')todo.push(x);
 }}
 return ids;
}
export function scopedBoardWrite(beforeRaw,afterRaw,scope){
 if(!scope||scope.invalid||!beforeRaw)return null;
 const before=JSON.parse(beforeRaw),after=JSON.parse(afterRaw);
 if(before.pages.length!==after.pages.length||!before.pages[scope.page]||!after.pages[scope.page])return null;
 // Page/theme/assets/order elsewhere are not under pupil control.
 const meta=d=>Object.fromEntries(Object.entries(d).filter(([k])=>k!=='pages'&&k!=='pi'));
 if(!same(meta(before),meta(after)))return null;
 for(let i=0;i<before.pages.length;i++)if(i!==scope.page&&!same(before.pages[i],after.pages[i]))return null;
 const old=byId(before.pages),owned=new Set(scope.owned||[]),previous=before.pages[scope.page],next=after.pages[scope.page];
 const protectedObjects=before.pages.flat().filter(o=>!owned.has(o._id));
 for(const id of linkedIds(protectedObjects))owned.delete(id);
 // A prior object is editable only when the server attributed it to this grant.
 const fixed=previous.filter(o=>!owned.has(o._id));
 if(!same(fixed,next.filter(o=>old.has(o._id)&&!owned.has(o._id))))return null;
 const nextOwned=[];
 for(const o of next){
  const prev=old.get(o._id);
  if(!prev||owned.has(o._id)){
   if(prev&&prev.page!==scope.page)return null;
   if(!prev||!same(prev.o,o)){
    if(scope.kind==='zone'?!inkInside(o,scope.rect):!standalone(o))return null;
   }
   nextOwned.push(o._id);
  }
 }
 // Bounded per-member state; ordinary handwriting remains possible.
 return nextOwned.length<=500?nextOwned:null;
}
export function invalidateEditScopes(room,beforeRaw,afterRaw){
 if(!beforeRaw)return;
 const a=JSON.parse(beforeRaw),b=JSON.parse(afterRaw),old=byId(a.pages),next=byId(b.pages);
 const moved=a.pages.length!==b.pages.length||[...old].some(([id,v])=>next.has(id)&&next.get(id).page!==v.page);
 if(moved)for(const task of room.taskZones||[])task.invalid=true;
 for(const m of room.members){
  if(m.role==='owner'){delete m.editScope;continue;}
  if(!m.editScope)continue;
  if(moved){m.editScope.invalid=true;m.editScope.owned=[];delete m.editScope.taskDone;m.role='viewer';delete m.writeDuring;continue;}
  const previous=m.editScope.owned||[];
  m.editScope.owned=previous.filter(id=>{
   const p=old.get(id),q=next.get(id);
   return p&&q&&same(p,q);
  });
  if(previous.length!==m.editScope.owned.length)delete m.editScope.taskDone;
 }
}
export function invalidateAllEditScopes(room){
 for(const task of room.taskZones||[])task.invalid=true;
 for(const m of room.members){
  if(m.role==='owner'){delete m.editScope;continue;}
  if(m.editScope){m.editScope.invalid=true;m.editScope.owned=[];delete m.editScope.taskDone;m.role='viewer';delete m.writeDuring;}
 }
}
