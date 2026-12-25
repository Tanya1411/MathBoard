// What search engines and link previews read: robots.txt, sitemap.xml and the head of every public page.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
const root=new URL('../public/',import.meta.url),origin='https://mathboard.pp.ua';
const read=name=>readFileSync(new URL(name,root),'utf8');
const file=path=>path==='/'?'index.html':path.slice(1)+'.html';
const one=(html,re,what)=>{const all=[...html.matchAll(re)];assert.equal(all.length,1,what);return all[0][1]};

const robots=read('robots.txt');
assert.match(robots,/^Sitemap: https:\/\/mathboard\.pp\.ua\/sitemap\.xml$/m);
assert.doesNotMatch(robots,/^Disallow: *\S/m);
const paths=[...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>{assert.ok(m[1].startsWith(origin+'/'));return m[1].slice(origin.length)});
assert.equal(new Set(paths).size,paths.length);

const titles=new Set(),descriptions=new Set();
for(const path of paths){
 const name=file(path);assert.ok(existsSync(new URL(name,root)),name);
 // The board is an application: only its head is a page for search.
 const html=path==='/board'?read(name).slice(0,3000):read(name);
 titles.add(one(html,/<title>([^<]+)<\/title>/g,name+' title'));
 const description=one(html,/<meta name="description" content="([^"]+)">/g,name+' description');
 assert.ok(description.length<=170,name+' description is too long');descriptions.add(description);
 assert.equal(one(html,/<link rel="canonical" href="([^"]+)">/g,name+' canonical'),origin+path);
 assert.doesNotMatch(html,/<meta name="robots"[^>]*noindex/);
 if(path!=='/board')assert.equal([...html.matchAll(/<h1[ >]/g)].length,1,name+' h1');
 for(const [,src] of html.matchAll(/(?:src|href)="(?:\.\/|https:\/\/mathboard\.pp\.ua\/)(assets\/[^"]+)"/g))assert.ok(existsSync(new URL(src,root)),name+': '+src);
 for(const [,src] of html.matchAll(/property="og:image" content="https:\/\/mathboard\.pp\.ua\/([^"]+)"/g))assert.ok(existsSync(new URL(src,root)),name+': '+src);
 for(const [,href] of html.matchAll(/<a\b[^>]*\bhref="\.\/([a-z-]*)(?:#[^"]*)?"/g))assert.ok(existsSync(new URL(file('/'+href),root)),name+' links to '+href);
}
assert.equal(titles.size,paths.length,'Titles must differ');
assert.equal(descriptions.size,paths.length,'Descriptions must differ');

// Every page is either listed for search or closed to it.
for(const name of readdirSync(root).filter(n=>n.endsWith('.html')))if(!paths.some(p=>file(p)===name))assert.match(read(name),/<meta name="robots" content="noindex">/,name);
JSON.parse(one(read('index.html'),/<script type="application\/ld\+json">(.*?)<\/script>/gs,'structured data'));
console.log('Public pages, sitemap and link previews agree');
