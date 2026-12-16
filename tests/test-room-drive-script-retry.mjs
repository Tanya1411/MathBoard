import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/google-drive.js',import.meta.url),'utf8');
new vm.Script(src);
const a=src.indexOf('function loadScript(url,ready)'),b=src.indexOf('\n',src.indexOf('async function prepare()',a));
assert.ok(a>=0&&b>a);
let scripts=[],timers=new Map(),id=0,failAppend=false,configured=true;
const c=vm.createContext({loading:null,window:{},validConfig:()=>configured,document:{
 createElement(){return {removed:false,remove(){this.removed=true;}};},
 head:{append(s){scripts.push(s);if(failAppend)throw Error('append failed');}}
 },setTimeout(fn,delay){assert.equal(delay,20000);timers.set(++id,fn);return id;},clearTimeout(n){timers.delete(n);}});
vm.runInContext(src.slice(a,b),c);
configured=false;await c.prepare();assert.equal(scripts.length,0);configured=true;
let p=c.prepare(),q=c.prepare();assert.equal(scripts.length,1);
scripts.at(-1).onload();await Promise.all([assert.rejects(p,/не готова/),assert.rejects(q,/не готова/)]);
assert.equal(scripts.at(-1).removed,true);assert.equal(c.loading,null);assert.equal(timers.size,0);
c.window.google={accounts:{oauth2:{}}};p=c.prepare();assert.equal(scripts.length,2);
scripts.at(-1).onerror();await assert.rejects(p,/Не вдалося/);assert.equal(scripts.at(-1).removed,true);
p=c.prepare();[...timers.values()][0]();await assert.rejects(p,/не відповідає/);assert.equal(timers.size,0);
failAppend=true;p=c.prepare();await assert.rejects(p,/append failed/);assert.equal(timers.size,0);assert.equal(scripts.at(-1).removed,true);failAppend=false;
p=c.prepare();c.window.google.accounts.oauth2.initTokenClient=()=>{};scripts.at(-1).onload();await p;
assert.equal(c.loading,null);assert.equal(timers.size,0);assert.equal(scripts.at(-1).removed,false);
let count=scripts.length;await c.prepare();assert.equal(scripts.length,count);
p=c.loadScript('picker',()=>false);scripts.at(-1).onload();await assert.rejects(p,/не готова/);assert.equal(scripts.at(-1).removed,true);
assert.ok(src.includes("()=>typeof window.gapi?.load==='function'"));
console.log('Drive and Picker script failure cleanup, concurrent loading and retry OK');
