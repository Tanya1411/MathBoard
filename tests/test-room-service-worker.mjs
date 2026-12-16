import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const scope = 'https://mathboard.example/';
const handlers = new Map();
const stored = new Map();
let releaseWrite;
let writeGate = new Promise(resolve => { releaseWrite = resolve; });
let mode = 'online', cachePolicy = 'public, max-age=60', writes = 0;
const cache = {
  async match(key) { return stored.get(key)?.clone(); },
  async put(key, response) { writes++; await writeGate; stored.set(key, response); },
  async delete(key) { return stored.delete(key); }
};
vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
  URL, Response, Promise,
  self: { registration: { scope }, location: { origin: new URL(scope).origin },
    addEventListener(type, fn) { handlers.set(type, fn); } },
  caches: { async open() { return cache; } },
  fetch: async () => {
    if (mode === 'offline') throw new Error('offline');
    return new Response('board payload', { headers: { 'Cache-Control': cachePolicy } });
  }
});
function dispatch(path, headers = {}) {
  let response, lifetime;
  handlers.get('fetch')({
    request: new Request(new URL(path, scope), { headers }),
    respondWith(p) { response = p; },
    waitUntil(p) { lifetime = p; }
  });
  return { response, lifetime };
}
const first = dispatch('board');
assert.ok(first.response && first.lifetime);
let timer;
try {
  const response = await Promise.race([
    first.response,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Network response blocked by cache write')), 1000); })
  ]);
  assert.equal(await response.text(), 'board payload');
  assert.equal(writes, 1);
  assert.equal(stored.size, 0);
} finally {
  clearTimeout(timer);
  releaseWrite();
}
await first.lifetime;
assert.equal(await stored.get(scope + 'board').clone().text(), 'board payload');
mode = 'offline';
assert.equal(await (await dispatch('board').response).text(), 'board payload');
mode = 'online';
cachePolicy = 'private, no-store';
const privateRequest = dispatch('board');
assert.equal(await (await privateRequest.response).text(), 'board payload');
await privateRequest.lifetime;
assert.equal(stored.size, 0);
assert.equal(writes, 1);
assert.equal(dispatch('board', { Authorization: 'fixture' }).response, undefined);
assert.equal(dispatch('board', { Range: 'bytes=0-10' }).response, undefined);
console.log('PASS non-blocking cache, offline fallback, private response eviction and request exclusions');
