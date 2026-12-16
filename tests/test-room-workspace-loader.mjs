import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/google-workspace.js',import.meta.url),'utf8');
const a=src.indexOf('function prepare(){'),b=src.indexOf('function connect(){',a);
assert.ok(a>=0&&b>a);
let scripts=[],timers=new Map(),id=0,appendFail=false;
const c=vm.createContext({loader:null,window:{},document:{
 createElement(){return {removed:false,remove(){this.removed=true;}};},
 head:{append(s){scripts.push(s);if(appendFail)throw Error('append failed');}}
 },setTimeout(fn,delay){assert.equal(delay,20000);timers.set(++id,fn);return id;},clearTimeout(n){timers.delete(n);}});
vm.runInContext(src.slice(a,b),c);
let p=c.prepare();assert.equal(c.prepare(),p);assert.equal(scripts.length,1);
scripts.at(-1).onload();await assert.rejects(p,/не готова/);
assert.equal(scripts.at(-1).removed,true);assert.equal(timers.size,0);assert.equal(c.loader,null);
p=c.prepare();scripts.at(-1).onerror();await assert.rejects(p,/Не вдалося/);
assert.equal(scripts.at(-1).removed,true);assert.equal(c.loader,null);
p=c.prepare();[...timers.values()][0]();await assert.rejects(p,/не відповідає/);
assert.equal(scripts.at(-1).removed,true);assert.equal(timers.size,0);
appendFail=true;p=c.prepare();await assert.rejects(p,/append failed/);assert.equal(timers.size,0);assert.equal(scripts.at(-1).removed,true);appendFail=false;
p=c.prepare();c.window.google={accounts:{oauth2:{initTokenClient(){}}}};scripts.at(-1).onload();await p;
assert.equal(scripts.at(-1).removed,false);assert.equal(c.loader,null);assert.equal(timers.size,0);
const count=scripts.length;await c.prepare();assert.equal(scripts.length,count);
console.log('Workspace loader cleans failed scripts and permits retry after every failure');
