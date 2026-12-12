from pathlib import Path
import re, subprocess
s=Path(__file__).with_name('board.html').read_text()
guard=re.search(r'<script id="mb406-chain-guard">(.*?)</script>',s,re.S)[1]
fixture='''const assert=require('node:assert/strict');let items=[];
let geoResolveAnchor=a=>a.kind==='static'?{x:a.x,y:a.y}:geoConstructionGeometry(a.item)?.point;
let geoResolveLine=r=>r.item.a?[r.item.a,r.item.b]:null;
let geoConstructionGeometry=o=>{if(o.kind==='throw')throw Error('test');const a=geoResolveAnchor(o.anchors[0]);return a?{point:{x:a.x+1,y:a.y}}:null};
const root={kind:'static',x:2,y:3}, make=a=>({type:'geo-construction',anchors:[a]});const ref=item=>({kind:'geo-point',item});
'''
checks='''let a=make(root),b=make(ref(a)),c=make(ref(b));items=[c,b,a];assert.equal(geoConstructionGeometry(c).point.x,5);root.x=10;assert.equal(geoConstructionGeometry(c).point.x,13);items=[b,c];assert.equal(geoConstructionGeometry(c),null);items=[a,b,c];assert.equal(geoConstructionGeometry(c).point.x,13);a.anchors=[ref(c)];assert.equal(geoConstructionGeometry(c),null);a.anchors=[root];assert.equal(geoConstructionGeometry(c).point.x,13);assert.equal(geoConstructionGeometry(make(root)).point.x,11);assert.equal(geoResolveAnchor({kind:'midpoint',ref:{item:{type:'line'}}}),null);a.kind='throw';assert.equal(geoConstructionGeometry(c),null);delete a.kind;assert.equal(geoConstructionGeometry(c).point.x,13);console.log('PASS: 10 chain guard assertions (isolated resolver fixture)');'''
subprocess.run(['node','-e',fixture+guard+checks],check=True)
