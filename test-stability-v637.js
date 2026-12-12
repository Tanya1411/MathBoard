const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const path=require('path');const html=fs.readFileSync(path.join(__dirname,'board.html'),'utf8');
const script=html.match(/<script id="mb361-stress">([\s\S]*?)<\/script>/)[1];
let tests=0;
for(const [title,expected] of [['MathBoard — математична дошка v637',637],['MathBoard — математична дошка v123',123],['MathBoard',null]]){
 let blob,clicked=false;const controls={};for(const x of ['start','stop','save'])controls['[data-stress-'+x+']']={};
 const section={querySelector:k=>controls[k]};const panel={querySelector:()=>null,append:()=>{}};
 const document={title,body:{},getElementById:()=>panel,createElement(tag){return tag==='section'?section:{click(){clicked=true}}}};
 const URL={createObjectURL(b){blob=b;return 'blob:example'},revokeObjectURL(){}};
 vm.runInNewContext(script,{document,URL,Blob:class{constructor(parts){this.parts=parts}},MutationObserver:class{observe(){}},setTimeout:fn=>fn()});
 controls['[data-stress-save]'].onclick();assert.equal(clicked,true);tests++;
 const data=JSON.parse(blob.parts.join(''));assert.equal(data.version,expected);tests++;assert.equal(data.test,'isolated-render');tests++;assert.deepEqual(data.results,[]);tests++;
}
console.log(`${tests} assertions passed`);
