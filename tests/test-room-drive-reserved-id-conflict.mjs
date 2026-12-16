import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/google-drive.js',import.meta.url),'utf8');
const start=source.indexOf('async function createReservedPersonalFile(');
const end=source.indexOf('async function allSaveRow(',start);
assert.ok(start>=0&&end>start);
const record={id:'reserved-file-id',pending:{name:'Дошка.json'}};
const payload={type:'multipart/related',body:'payload'};
function scenario({status=409,raw='board-content',name='Дошка.json',active=true,readError=0}={}){
 const calls=[];
 const existing={raw,meta:{data:{id:record.id,name,version:'1'}}};
 const context=vm.createContext({
  async request(url,opts){calls.push(['POST',url,opts.method]);if(status)throw Object.assign(Error('HTTP '+status),{httpStatus:status});},
  allCheck(session){assert.equal(session,'session');if(!active)throw Error('Session changed');},
  async allRemote(id,session){calls.push(['READ',id,session]);if(readError)throw Object.assign(Error('Read failed'),{httpStatus:readError});return existing;}
 });
 vm.runInContext(source.slice(start,end),context);
 return {calls,existing,run:()=>context.createReservedPersonalFile(payload,record,'board-content','session')};
}
let s=scenario({status:0});assert.equal(await s.run(),null);assert.equal(s.calls.length,1);
s=scenario();assert.equal(await s.run(),s.existing);assert.deepEqual(s.calls.map(c=>c[0]),['POST','READ']);assert.equal(s.calls[1][1],record.id);
for(const opts of [{raw:'other-board'},{name:'other-name'}]){
 s=scenario(opts);await assert.rejects(s.run(),e=>e.recoverable===true);
 assert.equal(s.calls.length,2);
}
s=scenario({status:503});await assert.rejects(s.run(),e=>e.httpStatus===503);assert.equal(s.calls.length,1);
s=scenario({active:false});await assert.rejects(s.run(),/Session changed/);assert.equal(s.calls.length,1);
s=scenario({readError:404});await assert.rejects(s.run(),e=>e.httpStatus===404);assert.equal(s.calls.length,2);
console.log('Reserved Drive file conflicts verify same ID and content without creating duplicates');
