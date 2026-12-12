const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(__dirname+'/'+p,'utf8');let n=0;
const eq=(a,b)=>{assert.equal(a,b);n++},ok=a=>{assert.ok(a);n++};
async function rejects(p,pattern){await assert.rejects(p,pattern);n++;}
async function precache(){
 const scope='https://test.example/',code=read('sw.js');
 for(const problem of [null,{status:206},{status:404},{status:503},{headers:{'Cache-Control':'no-store'}},{headers:{'Cache-Control':'private'}},{headers:{'Content-Range':'bytes 0-4/8'}},{headers:{Vary:'*'}},{headers:{Vary:'Cookie'}},{headers:{Vary:'Authorization'}},'redirect']){
  for(const asset of ['board','assets/help.webp']){
   const events={},entries=new Map(),options=[];
   const self={registration:{scope},location:{origin:new URL(scope).origin},addEventListener:(k,f)=>events[k]=f};
   vm.runInNewContext(code,{self,URL,Response,caches:{open:async()=>({put:async(k,v)=>entries.set(k,v)})},fetch:async(u,o)=>{options.push(o);const issue=u===scope+asset?problem:null;const r=new Response('resource',issue&&issue!=='redirect'?issue:{});if(issue==='redirect')Object.defineProperty(r,'url',{value:'https://other.test/login'});return r}});
   let p;events.install({waitUntil:x=>p=x});
   if(problem&&asset==='board'){await rejects(p,/Offline resource unavailable/);eq(entries.size,0);}else{await p;eq(entries.size,problem?25:26);ok(entries.has(scope+'google-workspace.js'));eq(entries.has(scope+asset),!problem);ok(entries.has(scope+'board'));}
   ok(options.every(o=>o.credentials==='omit'&&o.cache==='reload'));
  }
 }
}
const src=read('google-drive.js');const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
function session(){let detached=0,renders=0;const c={token:'old',expires:1,binding:{id:'old-file'},lessons:[{id:'old-file'}],nextPage:'next',listed:true,dialog:{querySelector(){return null}},detach(){detached++;c.binding=null},renderList(){renders++}};vm.createContext(c);vm.runInContext(slice('function adoptSession(','function status('),c);c.adoptSession('old',10);eq(detached,0);eq(c.lessons.length,1);eq(c.expires,10);c.adoptSession('new',20);eq(detached,1);eq(c.binding,null);eq(c.lessons.length,0);eq(c.nextPage,'');eq(c.listed,false);eq(c.token,'new');eq(c.expires,20);eq(renders,2);}
async function snapshots(){
 for(const tag of ['template-v1','project-v1']){
  for(const bad of [null,{id:'other'},{trashed:true},{version:'2'},{mimeType:'text/plain'},{appProperties:{mmcoMathBoard:'lesson-v1'}},{capabilities:{canDownload:false}},{size:100000000},{version:undefined},{etag:'"changed"'},'session']){
   let reads=0,decodes=0,refreshes=0;const m={id:'f',trashed:false,version:'1',mimeType:'application/json',appProperties:{mmcoMathBoard:tag},capabilities:{canDownload:true},size:5};
   const c={window:{mb322Templates:{decode(){decodes++}},mb325Projects:{decode(){decodes++}}},binding:null,archiving:false,token:'old',authOK:()=>true,archiveReady:()=>!c.archiving,refresh(){refreshes++},location:{search:''},URLSearchParams,base:'base',metaFor:async()=>{reads++;if(reads===2&&bad==='session')c.token='new';const change=reads===2&&bad&&typeof bad==='object'?bad:{};return {data:{...m,...change},etag:change.etag||'"one"'}},request:async()=>new Response('hello'),bounded:async r=>r.blob()};
   vm.createContext(c);vm.runInContext(slice('function sameRemote(','function guardLocal(')+'\n'+slice('const templateTag=','async function save(){'),c);
   const api=tag==='template-v1'?c.window.mb322Drive:c.window.mb325Drive;
   if(!bad){eq(await api.read('f'),'hello');eq(decodes,1);}else{await rejects(api.read('f'));eq(decodes,0);}
   eq(reads,2);eq(c.archiving,false);eq(refreshes,2);
  }
 }
}
async function listing(){
 for(const issue of [null,'session','dialog','closed','expired','malformed','bad-token','bad-row']){
  let renders=0;const c={token:'old',authOK:()=>issue!=='expired',dialog:{open:true},lessons:[{id:'old',name:'old'}],nextPage:'old-page',listed:true,base:'base',lessonFields:'id,name',URLSearchParams,renderList(){renders++},status(){},request:async()=>({json:async()=>{if(issue==='session')c.token='new';if(issue==='dialog')c.dialog={open:true};if(issue==='closed')c.dialog.open=false;if(issue==='malformed')return {files:{}};if(issue==='bad-token')return {files:[],nextPageToken:1};if(issue==='bad-row')return {files:[null]};return {files:[{id:'new',name:'new'}],nextPageToken:'next'}}})};
  vm.createContext(c);vm.runInContext(slice('function readListing(','function readableSnapshot(')+'\n'+slice('async function list(append=false)','async function renameLesson('),c);
  if(issue){await rejects(c.list());eq(c.lessons[0].id,'old');eq(c.nextPage,'old-page');eq(renders,0);}else{await c.list();eq(c.lessons[0].id,'new');eq(c.nextPage,'next');eq(renders,1);}
 }
}
(async()=>{await precache();session();await snapshots();await listing();console.log(n+' assertions passed')})().catch(e=>{console.error(e);process.exitCode=1});
