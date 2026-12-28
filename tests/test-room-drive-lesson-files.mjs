import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const drive=read('google-drive.js'),html=read('board.html');
const section=(src,a,b)=>{
 const start=src.indexOf(a),end=src.indexOf(b,start+1);
 assert.ok(start>=0&&end>start,a);
 return src.slice(start,end);
};
// Use the actual picker registry and Drive entry point with in-memory responses.
const code=new vm.Script([
 section(html,'const lessonKinds=[','const isPDF=file=>'),
 section(drive,'const native={','const validConfig='),
 section(drive,'function sameRemote(','function guardLocal('),
 section(drive,'function guardLocal(','\n'),
 section(drive,'async function openFile(id){','async function pick(){'),
 'window.mb54Import={fileKind,detectFile};openFile("item")'
].join('\n'));
async function run(name,mimeType,body,options={}){
 const state={requests:[],files:[],bound:0,checked:0,prompts:0,read:0};
 const host={open:true,close(){this.open=false}};
 const context={
  window:{
   mb54Board:{openFiles(files){assert.equal(host.open,false);state.files.push(...files)}},
   mb78CloudBoard:{snapshot:()=>state.local||'unchanged',validate(){state.checked++},load(raw){state.loaded=raw;return true}},
   mbDialogs:{openLesson:()=>{state.prompts++;return options.cancel?null:options.append?'append':'replace'}},
   mb336Packages:{appendLesson(raw){state.appended=raw}}
  },
  File,URLSearchParams,token:'fake',dialog:host,base:'https://drive.invalid',authOK:()=>true,
  max:25*1024*1024,bind(){state.bound++},bounded:async b=>b,
  metaFor:async id=>({data:{id,name,mimeType,trashed:false,size:options.size||body.length,
   version:++state.read===1?'1':options.changed?'2':'1',
   capabilities:{canDownload:!options.denied&&!(state.read===2&&options.revoked)}}}),
  async request(url){
   state.requests.push(url);
   if(options.edited)state.local='changed';
   return new Blob([body]);
  }
 };
 try{await code.runInNewContext(context)}catch(e){state.error=e.message}
 state.kinds=state.files.map(context.window.mb54Import.fileKind);
 state.open=host.open;
 return state;
}
for(const [name,mime,expected] of [
 ['Задачі.PPS','','ppt'],['Текст.doc','','doc'],['Таблиця.XLS','','xls'],['Знімок.tif','','tiff'],
 ['Рисунок.psd','','psd'],['Книга','','pdf'],['Підручник','image/vnd.djvu','djvu'],
 ['Матеріал.zip','','zip'],['Відео.webm','','mp4'],['Аудіо.ogg','','mp3'],['Побудова.ggb','','ggb'],
 ['Документ','application/vnd.google-apps.document','docx'],
 ['Таблиця','application/vnd.google-apps.spreadsheet','xlsx'],
 ['Презентація','application/vnd.google-apps.presentation','pptx']
]){
 const state=await run(name,mime,expected==='pdf'?'%PDF-1.7':'file');
 assert.deepEqual(state.kinds,[expected],name+' '+state.error);
 assert.equal(state.read,2);
 assert.equal(state.bound,0);
 assert.equal(state.prompts,0);
 assert.equal(state.requests[0].includes('/export?'),mime.startsWith('application/vnd.google-apps.'));
}
const pack=await run('Частини.json','application/json','{"format":"mathboard-lesson-import-v1","sections":[]}');
assert.deepEqual(pack.kinds,['json']);
assert.equal(pack.bound+pack.checked+pack.prompts,0);
const board=await run('Урок.json','application/json','{"pages":[[]]}');
assert.equal(board.loaded,'{"pages":[[]]}');
assert.equal(board.bound,1);assert.equal(board.prompts,1);assert.equal(board.checked,1);
const added=await run('Урок.json','application/json','{"pages":[[]]}',{append:true});
assert.equal(added.appended,'{"pages":[[]]}');
assert.ok(!added.loaded&&!added.bound&&!added.open&&!added.error,'the open board keeps its own Drive file');
const cancelled=await run('Урок.json','application/json','{"pages":[[]]}',{cancel:true});
assert.ok(cancelled.open&&!cancelled.error&&!cancelled.bound&&!cancelled.loaded);
for(const options of [{changed:true},{revoked:true},{denied:true},{size:260000000},{edited:true}]){
 const state=await run('Книга.djvu','image/vnd.djvu','bytes',options);
 assert.ok(state.error&&state.open&&!state.bound&&!state.files.length,JSON.stringify(options));
 if(options.denied||options.size)assert.equal(state.requests.length,0);
}
for(const [name,mime] of [['Інше.unknown','application/octet-stream'],['Папка','application/vnd.google-apps.folder'],['Урок.json','application/json']]){
 const state=await run(name,mime,'bad');
 assert.ok(state.error&&!state.files.length&&!state.bound&&state.open);
}
console.log('PASS Drive uses the lesson picker formats, retains JSON binding and rejects changed, oversized or unavailable files');
