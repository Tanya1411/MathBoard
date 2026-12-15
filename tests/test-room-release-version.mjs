import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=n=>readFileSync(new URL('../public/'+n,import.meta.url),'utf8');
const html=read('index.html'),board=read('board.html'),sw=read('sw.js');
// Product releases can update services without renaming the unchanged board core.
const version=board.match(/<title>MathBoard — математична дошка · (v\d+)<\/title>/)?.[1];
const core=board.match(/src="\.\/(board-core-v\d+\.js)"/)?.[1];
assert.ok(version&&core);
assert.ok(html.includes('class="beta">'+version+' · Бета'));
assert.ok(html.includes('сайт '+version+' / дошка '+version));
assert.ok(html.includes('href="#updates">'+version+' · Оновлення'));
assert.ok(new RegExp('<h[34]>'+version+' ·').test(html));
assert.ok(html.includes('site.js?v='+version.slice(1)));
assert.ok(sw.includes('site.js?v='+version.slice(1)));
assert.ok(sw.includes(core));
assert.ok(sw.includes(version+'-'));
assert.ok(read(core).length>0);
console.log('Homepage, release notes, board title, core and offline site version synchronized');
