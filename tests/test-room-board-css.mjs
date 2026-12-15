import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../public/'+name, import.meta.url),'utf8');
const html=read('board.html'), css=read('board-layout-v714.css'), sw=read('sw.js');
const ids=["redesign-v3-styles","lesson-mode-v4-styles","mathboard-v6-geometry-styles","precision-construction-v6-5-styles"];
const link='<link rel="stylesheet" href="./board-layout-v714.css" id="mb-board-layout-styles">';
assert.equal(html.split(link).length,2,'one external stylesheet');
assert.ok(html.indexOf(link)>html.indexOf('<style id="redesign-v2">'));
assert.ok(html.indexOf(link)<html.indexOf('<style id="mb946-style">'));
let last=-1; for(const id of ids){const pos=css.indexOf('/* '+id+' */');assert.ok(pos>last,'CSS cascade order');last=pos;assert.ok(!html.includes('<style id="'+id+'">'));}
assert.ok(css.length>22000);
for(const line of ['const ASSETS=','const CORE=']) assert.ok(sw.split('\n').find(x=>x.startsWith(line))?.includes('./board-layout-v714.css'),'offline cache: '+line);
console.log('Board layout stylesheet: cascade order and offline cache OK');
