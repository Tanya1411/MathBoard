const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;
const eq=(a,b)=>{assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));n++},bad=(f,r)=>{assert.throws(f,r);n++};
const cut=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
let reads=0,decodes=0;
const c=vm.createContext({Blob,Image:class{constructor(){this.naturalWidth=100;this.naturalHeight=80}async decode(){decodes++}},FileReader:class{readAsDataURL(){this.result='data:image/png;base64,YQ==';this.onload()} }});
vm.runInContext(cut('function mb649FormulaSize(','// v54: import teacher-authored material')+cut('const mb649OfficeImages=','async function mb56Paragraph'),c);
const p=(a)=>({title:'Урок',body:'[[MB:1]]',assets:[a]}), valid=a=>c.mb630ValidateParts([p(a)]), ch={t:'c',v:'x'}, formula={type:'formula',tree:[{t:'f',s:[[ch],[{t:'c',v:'2'}]]}]};
eq(valid(formula),true);eq(valid({type:'mathgrid',rows:[[[ch],[]]]}),true);
for(const tree of [null,[null],[{t:'unknown',s:[[]]}],[{t:'f',s:[[]]}],[{t:'c',v:5}],[{t:'c',v:'x',s:[]}],Array(20001).fill(ch)])bad(()=>valid({type:'formula',tree}),/формул/);
let deep=[ch];for(let i=0;i<66;i++)deep=[{t:'r',s:[deep]}];bad(()=>valid({type:'formula',tree:deep}),/глибока/);
bad(()=>valid({type:'mathgrid',rows:[[null]]}),/формул/);bad(()=>valid({type:'unknown'}),/Непідтримуване/);
const q={x:0,y:0,w:100,h:100,rot:0};eq(valid({type:'slideShape',shape:'rect',place:q}),true);bad(()=>valid({type:'slideShape',shape:'bad',place:q}),/фігура/);bad(()=>valid({type:'slideShape',shape:'rect'}),/фігура/);
for(const k of ['x','y','w','h'])bad(()=>valid({type:'slideText',text:'x',place:{...q,[k]:Infinity}}),/розташування/);
for(const fs of [-1,0,Infinity,200])bad(()=>valid({type:'slideText',text:'x',fs}),/текст/);
const img={type:'image',url:'data:image/png;base64,YQ==',w:100,h:80};eq(valid(img),true);bad(()=>valid({...img,url:'https://example.com/a.png'}),/зображення/);bad(()=>valid({...img,w:1.5}),/зображення/);bad(()=>c.mb630ValidateParts([p(img),p({...img,w:200})]),/Неузгоджені/);
const repeated={...img,w:4000,h:4000};eq(c.mb630ValidateParts(Array.from({length:12},()=>p({...repeated}))),true);
const table={type:'table',rows:[Array(100).fill(''),...Array.from({length:149},()=>[''])]};eq(valid(table),true);bad(()=>c.mb630ValidateParts([p(table),p(table)]),/великий/);
eq(valid({type:'valueTableImport',values:[{x:1,y:2}],plot:'points'}),true);bad(()=>valid({type:'valueTableImport',values:[{x:NaN,y:2}],plot:'line'}),/значень/);bad(()=>valid({type:'valueTableImport',values:[{x:1,y:2}],plot:'bad'}),/значень/);
bad(()=>c.mb630ValidateParts([{...p(img),slide:{w:0,h:10}}]),/слайда/);
for(const sep of [',',';','\t'])for(let i=1;i<=40;i++){
 let rows=[['Назва'],...Array.from({length:4},(_,j)=>[String(i+j),'a,b;c\td','рядок\n"два"'])];
 const line=r=>r.map(v=>'"'+v.replace(/"/g,'""')+'"').join(sep);let raw='\n'+rows.map(line).join('\r\n');
 eq(c.mb630CSVSeparator(raw),sep);eq(c.mb56CSV(raw,sep),[[''],...rows]);
}
bad(()=>c.mb56CSV('a"b,c',','),/лапок/);
vm.runInContext(cut('function mb649PageFocusIndex(','  cards.addEventListener'),c);
for(let len=1;len<=150;len+=7)for(let i=0;i<len;i++){
 eq(c.mb649PageFocusIndex('ArrowLeft',i,len),Math.max(0,i-1));eq(c.mb649PageFocusIndex('ArrowUp',i,len),Math.max(0,i-1));
 eq(c.mb649PageFocusIndex('ArrowRight',i,len),Math.min(len-1,i+1));eq(c.mb649PageFocusIndex('ArrowDown',i,len),Math.min(len-1,i+1));
 eq(c.mb649PageFocusIndex('Home',i,len),0);eq(c.mb649PageFocusIndex('End',i,len),len-1);eq(c.mb649PageFocusIndex('Enter',i,len),-1);
}
eq(c.mb649PageFocusIndex('Home',-1,2),-1);eq(c.mb649PageFocusIndex('End',0,0),-1);
(async()=>{const z={has:()=>true,read:async()=>{reads++;return new Uint8Array([1])}},assets=[],warn=[];eq(await c.mb56Image(z,'x.png',assets,warn),'[[MB:1]]');assets[0].place=q;eq(await c.mb56Image(z,'x.png',assets,warn),'[[MB:2]]');eq(reads,1);eq(decodes,1);eq(assets[1].place===undefined,true);eq(assets[0].url,assets[1].url);eq(warn,[]);
for(const snippet of ['imageByData.get(a.url)','excelCells+=values.length','texts.length+Math.ceil(rows.length/16)>150','files.length>150','s.length>2000000']){assert.ok(s.includes(snippet));n++;}console.log(n+' assertions passed');})().catch(e=>{console.error(e);process.exitCode=1});
