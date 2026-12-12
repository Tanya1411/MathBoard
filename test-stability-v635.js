const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync(__dirname+'/site.js','utf8');let n=0;
function eq(a,b){assert.equal(a,b);n++}function ok(v){assert.ok(v);n++}
const part=k=>s.split('// mb635-'+k+'-start')[1].split('// mb635-'+k+'-end')[0];
const graph=vm.runInNewContext(part('graph')+';mb635Graph');
for(let a=-2;a<=2;a+=.25)for(let c=-3;c<=3;c+=.5){let g=graph(a,c);eq(g.unit,24);eq(g.vertexY,135-24*c);ok(g.grid.includes('M234 10V260'));ok(g.grid.includes('M20 111H400'));ok(g.labels.includes('>1</text>'));const coords=g.path.match(/[ML]([^ ]+) ([^ ]+)/g);eq(coords.length,321);for(const i of [0,80,160,240,320]){const [px,py]=coords[i].slice(1).split(' ').map(Number),x=(px-210)/24;ok(Math.abs(py-(135-24*(a*x*x+c)))<1e-8)}eq(Number(coords[160].slice(1).split(' ')[1]),g.vertexY)}
for(const fail of ['none','url','create','append','click']){let removed=0,revoked=0,clicked=0;const a={remove(){removed++},click(){if(fail==='click')throw Error('click');clicked++}};const context={Blob,URL:{createObjectURL(){if(fail==='url')throw Error('url');return 'blob:test'},revokeObjectURL(){revoked++}},document:{createElement(){if(fail==='create')throw Error('create');return a},body:{append(){if(fail==='append')throw Error('append')}}},setTimeout:f=>f()};const run=vm.runInNewContext(part('report')+';mb635ReportDownload',context);eq(run('test'),fail==='none');eq(clicked,fail==='none'?1:0);eq(revoked,fail==='url'?0:1);eq(removed,['none','append','click'].includes(fail)?1:0)}
console.log(n+' assertions passed');
