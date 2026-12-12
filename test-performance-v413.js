// v413: short-lived index for a single synchronous toolbar refresh.
function mb413PageIndex(page){const live=new Set(page),groups=new Map();for(const o of page){if(!o.boardGroup)continue;let g=groups.get(o.boardGroup);if(!g)groups.set(o.boardGroup,g=[]);g.push(o);}return {live,members:o=>o?.boardGroup?(groups.get(o.boardGroup)||[]):o?[o]:[]};}
const assert=require('node:assert/strict');
const a={boardGroup:'g'},b={boardGroup:'g'},c={},d={boardGroup:'h'};const page=[a,b,c,d];let i=mb413PageIndex(page);
assert.deepEqual(i.members(a),[a,b]);assert.deepEqual(i.members(b),[a,b]);assert.deepEqual(i.members(c),[c]);assert.deepEqual(i.members(null),[]);assert.equal(i.live.has(a),true);assert.equal(i.live.has({}),false);
page.splice(0,1);i=mb413PageIndex(page);assert.equal(i.live.has(a),false);assert.deepEqual(i.members(b),[b]);b.boardGroup='h';i=mb413PageIndex(page);assert.deepEqual(i.members(b),[b,d]);assert.deepEqual(i.members(a),[]);
const big=Array.from({length:10000},(_,n)=>({boardGroup:'g'+Math.floor(n/10)}));i=mb413PageIndex(big);assert.equal(i.live.size,10000);assert.equal(i.members(big[9999]).length,10);console.log('PASS: 12 assertions');
