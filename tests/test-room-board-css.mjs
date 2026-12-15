import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../public/'+name, import.meta.url),'utf8');
const html=read('board.html'), css=read('board-layout-v715.css'), sw=read('sw.js');
const ids=["redesign-v3-styles","lesson-mode-v4-styles","mathboard-v6-geometry-styles","precision-construction-v6-5-styles","mb946-style","head-layout-block-2","head-layout-block-3","mb949-style","mb950-animation-style","mb951-style","mb952-style","mb953-style","mb954-style","mb956-style","head-layout-block-11","head-layout-block-12","head-layout-block-13","mb102-style","head-layout-block-15","head-layout-block-16","head-layout-block-17"];
const link='<link rel="stylesheet" href="./board-layout-v715.css" id="mb-board-layout-styles">';
assert.equal(html.split(link).length,2,'one external stylesheet');
assert.ok(html.indexOf(link)>html.indexOf('<style id="redesign-v2">'));
assert.ok(html.indexOf(link)<html.indexOf('<meta name="theme-color"'));
let last=-1; for(const id of ids){const pos=css.indexOf('/* '+id+' */');assert.ok(pos>last,'CSS cascade order: '+id);last=pos;assert.ok(!html.includes('<style id="'+id+'">'));}
assert.ok(css.length>40000);
for(const line of ['const ASSETS=','const CORE=']) assert.ok(sw.split('\n').find(x=>x.startsWith(line))?.includes('./board-layout-v715.css'),'offline cache: '+line);
console.log('Board layout stylesheet: cascade order and offline cache OK');
