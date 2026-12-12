"""Run actual board validation and page-copy functions in Node, without a DOM."""
from pathlib import Path
import subprocess, tempfile
s = Path(__file__).with_name('board.html').read_text()
validate = s[s.index('function mbValidateLesson(raw)'):s.index(' function mbStatus(state,detail)')]
clone = s[s.index('function clonePage(pg)'):s.index('function mbImageIds(pg)')]
fix = s[s.index('function fixRefs(o,map)'):s.index('function restore(s)')]
img = s[s.index('function mbImageIds(pg)'):s.index('function full()')]
checks = r'''
const assert=require('node:assert/strict');
const p=(x,y)=>({x,y});
const line=()=>({type:'line',_id:1,a:p(0,0),b:p(6,0)});
const dep=(id,source)=>({type:'geo-construction',kind:'midperp',_id:id,anchors:[{kind:'endpoint',item:{$id:source},key:'a'},{kind:'endpoint',item:{$id:source},key:'b'}]});
const v=pages=>mbValidateLesson(JSON.stringify({pages,pi:0}));
let count=0;const test=(name,f)=>{f();count++;console.log('PASS '+name)};
test('same-page dependency',()=>v([[line(),dep(2,1)]]));
test('cross-page dependency rejected',()=>assert.throws(()=>v([[line()],[dep(2,1)]]),/іншу сторінку/));
test('missing source rejected',()=>assert.throws(()=>v([[dep(2,1)]]),/відсутня/));
test('self-cycle rejected',()=>assert.throws(()=>v([[dep(2,2)]]),/Циклічна/));
test('mutual cycle rejected',()=>assert.throws(()=>v([[dep(2,3),dep(3,2)]]),/Циклічна/));
test('independent pages accepted',()=>v([[line()],[]]));
const plane={type:'plane',_id:3,a:p(0,0),b:p(100,100),sx:1,sy:1};
const pt={type:'pt',_id:4,X:2,Y:3,pl:{$id:3}};
test('local coordinate point',()=>v([[plane,pt]]));
test('cross-page coordinate point rejected',()=>assert.throws(()=>v([[plane],[pt]]),/іншу сторінку/));
let pages=[],HID=10;function snap(){}function mb345RemapLabCopy(){}function mbGroupId(){return 'new-group'}
test('copied page links to copied source, not original',()=>{const a=line(),b=dep(2,1);fixRefs(b,{1:a});pages=[[a,b]];const c=clonePage(pages[0]);assert.notEqual(c[0],a);assert.equal(c[1].anchors[0].item,c[0]);assert.equal(c[1].anchors[1].item,c[0]);assert.notEqual(c[0]._id,a._id);c[0].a.x=42;assert.equal(a.a.x,0);assert.equal(c[1].anchors[0].item.a.x,42);});
console.log(`${count} checks passed`);
'''
subprocess.run(['node','-e',validate+'\n'+clone+'\n'+fix+'\n'+img+'\n'+checks],check=True)
