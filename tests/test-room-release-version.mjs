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
// The homepage may group consecutive releases into one heading.
function hasReleaseHeading(html,version){
 const current=Number(version.slice(1));
 return [...html.matchAll(/<h[34]>v(\d+)(?:[–—-]v?(\d+))? ·/g)].some(m=>{
  const start=Number(m[1]),end=Number(m[2]||m[1]);
  return start<=end&&end===current;
 });
}
assert.ok(hasReleaseHeading(html,version),'Latest version missing from release history');
assert.ok(hasReleaseHeading('<h4>v728 · Update</h4>','v728'));
assert.ok(hasReleaseHeading('<h4>v727–v728 · Updates</h4>','v728'));
assert.ok(!hasReleaseHeading('<h4>v727 · Old</h4>','v728'));
assert.ok(!hasReleaseHeading('<h4>v727–v729 · Future</h4>','v728'));
assert.ok(!hasReleaseHeading('<h4>v729–v728 · Invalid</h4>','v728'));
assert.ok(html.includes('site.js?v='+version.slice(1)));
assert.ok(sw.includes('site.js?v='+version.slice(1)));
assert.ok(sw.includes(core));
assert.ok(sw.includes(version+'-'));
assert.ok(read(core).length>0);
console.log('Homepage, release notes, board title, core and offline site version synchronized');
