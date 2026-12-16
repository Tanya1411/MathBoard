import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const core=readFileSync(new URL('../public/board-core-v718.js',import.meta.url),'utf8');
const start=core.indexOf('function switchTo(id){');
const end=core.indexOf('function add(){',start);
assert.ok(start>=0&&end>start);
const a='a'.repeat(32),b='b'.repeat(32),c='c'.repeat(32);
function fixture({block=false,fail=false,flushFail=false}={}){
 const cached={raw:'B',hist:['b0','b1'],hpos:1};
 const states=new Map([[b,cached],[c,{raw:'C'}]]);
 const applies=[],cloud=[];
 const context=vm.createContext({
  active:a,rows:[a,b,c].map(id=>({id})),states,
  valid:id=>[a,b,c].includes(id),document:{activeElement:{blur(){}}},
  mb618PageEditingAllowed:()=>true,mbValidateLesson(){},empty:()=>'',storageKey:id=>id,
  localStorage:{getItem:id=>id===b?'B':'C'},mbLastSaved:'stale',full:()=>{throw Error('duplicate serialization')},
  capture:raw=>({raw,hist:['a0','a1'],hpos:1}),tell(){},
  window:{mb311RoomBoard:{idle:()=>true},mb309Cloud:{canSwitchTab:()=>true,switchTab(from,to){cloud.push([from,to]);return !block}},
   mb78CloudBoard:{snapshot(){}},mb97SaveBeforeReload:()=>{if(flushFail)return false;context.mbLastSaved='A';return true}},
  v917Group:{clear(){}},apply(id,raw,state){applies.push([id,raw,state]);if(fail&&id===b)throw Error('fixture failure')},
  URL,location:{href:'https://example.invalid/board'},history:{replaceState(){}},saveRegistry(){},render(){}
 });
 vm.runInContext(core.slice(start,end),context);
 return {context,states,cached,applies,cloud,run:()=>context.switchTo(b)};
}
{
 const f=fixture();assert.equal(f.run(),true);
 assert.equal(f.context.active,b);assert.equal(f.states.has(b),false);
 assert.equal(f.states.has(a),true);assert.equal(f.states.has(c),true);
 assert.equal(f.applies[0][2],f.cached);
 assert.deepEqual(Array.from(f.states.get(a).hist),['a0','a1']);
 assert.equal(f.states.get(a).raw,'A');
}
for(const options of [{block:true},{fail:true},{flushFail:true}]){
 const f=fixture(options);assert.equal(f.run(),false);
 assert.equal(f.context.active,a);assert.equal(f.states.has(a),false);
 assert.equal(f.states.get(b),f.cached);assert.equal(f.states.has(c),true);
 if(options.fail){assert.equal(f.applies[1][0],a);assert.equal(f.applies[1][1],'A');assert.deepEqual(f.cloud,[[a,b],[b,a]])}
 if(options.flushFail){assert.deepEqual(f.applies,[]);assert.deepEqual(f.cloud,[]);}
}
console.log('Active board history is not retained in inactive cache; failure preserves rollback state');
