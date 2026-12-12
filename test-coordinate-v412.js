function mb407CloneSelection(list, universe, page, remapLab, newGroup){
 const selected=new Set(list), all=new Set(universe), local=new Set(page), copies=new Map(), groups=new Map(), labs=new Map();
 if(!list.length||selected.size!==list.length||list.some(o=>!local.has(o)))throw Error('Некоректний вибір.');
 for(const o of list)copies.set(o,{});
 const seen=new Map(), active=new Set();
 function clone(v){if(!v||typeof v!=='object')return v;if(all.has(v)){if(!copies.has(v))throw Error('Виберіть також усі вихідні об’єкти побудови.');return copies.get(v);}
 if(Object.hasOwn(v,'$id'))throw Error('Невідновлена залежність.');if(active.has(v))throw Error('Циклічні дані.');if(seen.has(v))return seen.get(v);
 const q=Array.isArray(v)?[]:{};seen.set(v,q);active.add(v);for(const k of Object.keys(v))q[k]=clone(v[k]);active.delete(v);return q;}
 for(const o of list){const q=copies.get(o);for(const k of Object.keys(o))if(k!=='_id')q[k]=clone(o[k]);remapLab(q,labs);if(q.boardGroup){if(!groups.has(q.boardGroup))groups.set(q.boardGroup,newGroup());q.boardGroup=groups.get(q.boardGroup);}}
 return list.map(o=>copies.get(o));
}
// v412: translate the coordinate frame, not its mathematical children.
function mb412Coordinate(o){return !!o&&!o.face&&['plane','pt','func','curve'].includes(o.type);}
function mb412ShiftCopies(copies,dx,dy,moveItem){
 const set=new Set(copies);
 for(const o of copies){if((o.type==='pt'||o.type==='func')&&(!set.has(o.pl)||o.pl.type!=='plane'))throw Error('Виберіть координатну площину.');
 if(o.type==='curve'&&(!Array.isArray(o.ref)||o.ref.some(p=>!set.has(p)||p.type!=='pt')))throw Error('Виберіть усі точки кривої.');}
 for(const o of copies){if(mb412Coordinate(o)&&o.type!=='plane')continue;moveItem(o,dx,dy);}
}

const assert=require('node:assert/strict');
const plane={type:'plane',a:{x:0,y:0},b:{x:100,y:100},sx:2,sy:3};
const pt={type:'pt',pl:plane,X:2,Y:3};const graph={type:'func',pl:plane,expr:'2*x'};const trace={type:'pt',pl:plane,X:1,Y:2,refs:[graph]};const curve={type:'curve',ref:[pt,trace]};
const source=[plane,pt,graph,trace,curve];const c=mb407CloneSelection(source,source,source,()=>{},()=>1);
const calls=[];mb412ShiftCopies(c,20,30,(o,x,y)=>{calls.push(o);o.a.x+=x;o.a.y+=y;o.b.x+=x;o.b.y+=y;});
assert.equal(calls.length,1);assert.equal(c[0].a.x,20);assert.equal(c[0].a.y,30);assert.equal(plane.a.x,0);assert.equal(c[1].X,2);assert.equal(c[1].Y,3);assert.equal(c[1].pl,c[0]);assert.equal(c[2].pl,c[0]);assert.equal(c[3].refs[0],c[2]);assert.equal(c[4].ref[0],c[1]);assert.throws(()=>mb407CloneSelection([pt],source,source,()=>{},()=>1));assert.throws(()=>mb412ShiftCopies([pt],1,1,()=>{}));assert.throws(()=>mb412ShiftCopies([curve],1,1,()=>{}));console.log('PASS: 13 assertions');
