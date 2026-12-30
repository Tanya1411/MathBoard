// The address of support is written once in the code; the text of the public pages must give the same one.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('../public/',import.meta.url),read=name=>readFileSync(new URL(name,root),'utf8');
const email=read('action-dialogs.js').match(/const SUPPORT='([^'\s]+@[^'\s]+)'/)[1];
const other=[],pages=readdirSync(root).filter(n=>n.endsWith('.html'));
for(const name of pages)for(const [,to,text] of read(name).matchAll(/href="mailto:([^"?]+)[^"]*">([^<]*)</g))if(to!==email||text!==email)other.push(name);
assert.deepEqual(other,[],'These pages still have another address of support than action-dialogs.js');
// Google checks that the policy and the terms name a contact without any script.
for(const name of ['index.html','privacy.html','terms.html'])assert.ok(read(name).includes('mailto:'+email),name);
for(const name of ['index.html','board.html'])assert.match(read(name),/data-support/,name);
console.log('Support address agrees on '+pages.length+' pages');
