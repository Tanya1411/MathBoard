import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
new vm.Script(src);
const a=src.indexOf('const failedTeacherGsiScripts='),b=src.indexOf('function cleanTeacherName(',a);
assert.ok(a>=0&&b>a);
function script(){return {handlers:new Map(),removed:false,addEventListener(k,f){this.handlers.set(k,f)},removeEventListener(k,f){if(this.handlers.get(k)===f)this.handlers.delete(k)},remove(){this.removed=true}}}
const stale=script(),scripts=[stale],timers=new Map();let id=0,failAppend=false;
const c=vm.createContext({teacherGsiLoad:null,window:{},document:{querySelectorAll:()=>scripts.filter(s=>!s.removed),createElement:script,head:{append(s){scripts.push(s);if(failAppend)throw Error('append failed')}}},setTimeout(fn,ms){assert.equal(ms,15000);timers.set(++id,fn);return id},clearTimeout(n){timers.delete(n)}});
vm.runInContext(src.slice(a,b),c);
let p=c.loadTeacherGsi();assert.equal(c.loadTeacherGsi(),p);assert.equal(scripts.length,1);
[...timers.values()][0]();await assert.rejects(p,/Не вдалося/);assert.equal(stale.removed,false);assert.equal(stale.handlers.size,0);assert.equal(c.teacherGsiLoad,null);
p=c.loadTeacherGsi();assert.equal(scripts.length,2);scripts.at(-1).handlers.get('load')();await assert.rejects(p,/не готовий/);assert.equal(scripts.at(-1).removed,true);assert.equal(timers.size,0);
failAppend=true;p=c.loadTeacherGsi();await assert.rejects(p,/append failed/);assert.equal(scripts.at(-1).removed,true);assert.equal(timers.size,0);failAppend=false;
p=c.loadTeacherGsi();c.window.google={accounts:{oauth2:{initCodeClient(){}}}};scripts.at(-1).handlers.get('load')();await p;assert.equal(scripts.at(-1).removed,false);assert.equal(c.teacherGsiLoad,null);assert.equal(timers.size,0);
const n=scripts.length;await c.loadTeacherGsi();assert.equal(scripts.length,n);
console.log('Unified Google login retries stale shared scripts without removing other modules scripts');
