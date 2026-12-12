const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync(__dirname+'/google-drive.js','utf8');const src=s.slice(s.indexOf('function lessonMutationGuard('),s.indexOf('async function openFile('));
let n=0;const eq=(a,b)=>{assert.deepEqual(a,b);n++};const reject=async(p,re)=>{await assert.rejects(p,re);n++};
const f={id:'abc/def',name:'Тест.json',version:'42',trashed:false,mimeType:'application/json',appProperties:{mmcoMathBoard:'lesson-v1'},capabilities:{canRename:true,canCopy:true,canTrash:true}};
function harness(op,opt={}){const calls=[],notes=[];let lists=0,detachments=0;const expected=op==='copy'?{id:'new',name:'Копія.json',mimeType:'application/json',trashed:false,appProperties:{mmcoMathBoard:'lesson-v1'}}:op==='rename'?{id:f.id,name:'Копія.json',trashed:false}:{id:f.id,trashed:true};
 const c={token:'a',dialog:{open:true},base:'https://www.googleapis.com/drive/v3/files',lessonFields:'id,name,version',authOK:()=>true,confirm:()=>opt.accept!==false,prompt:()=>opt.cancel?null:'Копія',lessonName:x=>x+'.json',binding:opt.binding||null,strongETag:x=>/^"[^"\r\n]+"$/.test(x),list:async()=>{lists++;if(opt.listFail)throw Error('list failed')},detach:()=>{detachments++;c.binding=null},status:x=>notes.push(x),request:async(u,o)=>{calls.push({u,o});if(o&&opt.fail)throw Error('network');return {headers:{get:()=>opt.etag===undefined?'"42"':opt.etag},json:async()=>{if(!o&&opt.switchAccount)c.token='b';return o?(opt.result||expected):(opt.old||f)}}}};
 vm.createContext(c);vm.runInContext(src,c);return {c,calls,notes,lists:()=>lists,detachments:()=>detachments};}
(async()=>{for(const op of ['rename','copy','trash']){let h=harness(op);await h.c.mutateLesson(f,op);eq(h.calls.length,2);eq(h.calls[1].o.method,op==='copy'?'POST':'PATCH');eq(h.calls[1].o.headers['If-Match'],'"42"');eq(h.lists(),1);eq(h.notes.length,1);eq(h.calls[0].u.includes('abc%2Fdef'),true);const data=JSON.parse(h.calls[1].o.body);if(op==='copy'){eq(data.parents,['root']);eq(h.calls[1].u.includes('ignoreDefaultVisibility=true'),true);eq(data.appProperties.mmcoMathBoard,'lesson-v1');}else eq(data,op==='trash'?{trashed:true}:{name:'Копія.json'});
 for(const patch of [{id:'x'},{version:'43'},{name:'old'},{trashed:true},{mimeType:'text/plain'},{appProperties:{}},{capabilities:{}}]){h=harness(op,{old:{...f,...patch}});await reject(h.c.mutateLesson(f,op),/Файл змінився/);eq(h.calls.length,1);}
 h=harness(op,{switchAccount:true});await reject(h.c.mutateLesson(f,op),/Сеанс/);eq(h.calls.length,1);
 h=harness(op,{binding:{id:f.id,latest:'a',saved:'b'}});await reject(h.c.mutateLesson(f,op),/незаписані/);eq(h.calls.length,1);eq(h.detachments(),0);
 h=harness(op,{binding:{id:f.id,latest:'a',saved:'a'}});await h.c.mutateLesson(f,op);eq(h.detachments(),op==='copy'?0:1);
 h=harness(op,{accept:false,cancel:true});await h.c.mutateLesson(f,op);eq(h.calls.length,1);
 h=harness(op,{fail:true});await reject(h.c.mutateLesson(f,op),/не підтверджено/);eq(h.calls.length,2);eq(h.notes.length,0);
 h=harness(op,{result:{id:'wrong'}});await reject(h.c.mutateLesson(f,op),/не підтверджено/);eq(h.notes.length,0);
 h=harness(op,{listFail:true});await reject(h.c.mutateLesson(f,op),/підтверджено, але список/);eq(h.calls.length,2);
 h=harness(op,{etag:''});await h.c.mutateLesson(f,op);eq(h.calls[1].o.headers['If-Match'],undefined);
 h=harness(op);await reject(h.c.mutateLesson({...f,version:''},op),/Оновіть/);eq(h.calls.length,0);
 }console.log(n+' assertions passed');})().catch(e=>{console.error(e);process.exitCode=1});
