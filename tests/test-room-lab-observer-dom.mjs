import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/board-core-v718.js',import.meta.url),'utf8');
new vm.Script(source);
const observers=[...source.matchAll(/new MutationObserver\((records=>\{if\(records\.some\(r=>Array\.from\(r\.addedNodes\)\.some\(n=>n\.nodeType===1\)\|\|Array\.from\(r\.removedNodes\)\.some\(n=>n\.nodeType===1\)\)\)(mount(?:605|585)?)\(\)\})\)\.observe\(document\.body,\{childList:true,subtree:true\}\)/g)];
assert.equal(observers.length,8);
for(const [,callback,fn] of observers){
 let calls=0;
 const check=vm.runInNewContext(callback,{[fn]:()=>calls++});
 const change=(addedNodes=[],removedNodes=[])=>({addedNodes,removedNodes});
 const text={nodeType:3},element={nodeType:1},comment={nodeType:8};
 check([change([text],[text]),change([comment])]);
 assert.equal(calls,0);
 check([change([element])]);assert.equal(calls,1);
 check([change([],[element])]);assert.equal(calls,2);
 check([change([text]),change([element]),change([],[element])]);assert.equal(calls,3);
}
assert.ok(source.includes('if(!dock.hidden)dock.hidden=true;return;}const q=linkedValues(o);if(dock.hidden)dock.hidden=false;'));
assert.ok(source.includes("if(dock555.hidden===visible)dock555.hidden=!visible;const display=visible?'flex':'none';if(dock555.style.display!==display)dock555.style.display=display;"));
console.log('Laboratory observers ignore text-only changes and retain element insertion/removal handling');
