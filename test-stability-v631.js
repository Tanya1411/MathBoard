const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');const src=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;
const c={};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function mb631HistoryKey'),src.indexOf('const studentHistory631=')),c);
function eq(a,b){assert.equal(a,b);n++}
const S=(pi,x)=>JSON.stringify({pi,pages:[[{x}]]});let old=S(0,0),base=S(0,1),newer=S(0,2),last=S(0,3);let h=c.mb631HistorySet();h.begin(base);eq(h.allows(old),false);eq(h.allows(base),true);eq(h.allows(S(1,1)),true);eq(h.allows(undefined),true);eq(h.allows(newer),false);h.record(newer,[old,base,newer]);eq(h.allows(newer),true);eq(h.allows(old),false);h.record(last,[newer,last]);eq(h.allows(base),false);eq(h.allows(newer),true);eq(h.allows(last),true);h.clear();eq(h.allows(last),false);h.begin(last);eq(h.allows(newer),false);eq(h.allows(last),true);
for(const m of ['teacher','student','demo']){eq(c.mb631ModeBlock(m,{}),'');for(const k of ['busy','present','classroom'])eq(Boolean(c.mb631ModeBlock(m,{[k]:true})),true);eq(Boolean(c.mb631ModeBlock(m,{online:true})),m==='student')}
eq(Boolean(c.mb631ModeBlock('other',{})),true);
for(const needle of ['window.mb128?.recordHistory?.(s,hist)','window.mb128?.canHistory?.(hist[before+delta])===false',"if(m==='student')studentHistory631.begin(HLAST||snap())",'else studentHistory631.clear()',"if(mode!=='teacher'||mb631ModeBlock('teacher',modeContext631())",'if(draft.length>=30)',"v917Group?.clear();setHandMode(false)"]){eq(src.includes(needle),true)}
console.log(n+' assertions passed');
