// The private Shelf (shelf.mjs) through the real Worker, offline: KV is an in-memory stand-in and
// a Face ID session is seeded straight into it the way auth.mjs stores one (sess:<sha256 hex>).
import worker from './index.mjs';
import { cleanCopy } from './shelf.mjs';
import { fakeWrites } from './fake-writes.mjs';
import assert from 'node:assert/strict';

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

const ORIGIN = 'https://family-holocron.pages.dev';
function fakeKV() {
  const m = new Map();
  return {
    m,
    async get(k, type) { const v = m.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
    async put(k, v, opts) { m.set(k, v); if (opts) m.set('__opts:' + k, JSON.stringify(opts)); },
    async delete(k) { m.delete(k); },
  };
}
const hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');

async function setup({ sites = ['games'] } = {}) {
  const env = {
    REPO: 'conflagarationman/game-tracker', BRANCH: 'main', GITHUB_TOKEN: 'fake', SYNC_KEY: 'k',
    ALLOWED_ORIGINS: ORIGIN, REQUIRE_AUTH: 'true', RP_ID: 'family-holocron.pages.dev', RP_ORIGIN: ORIGIN,
    SITE: 'games', AUTH_SECRET: 'x', FAMILY_AUTH: fakeKV(), SHELF: fakeKV(),
  };
  await env.FAMILY_AUTH.put('sess:' + await hex('tok'), JSON.stringify({ cred: 'c1' }));
  await env.FAMILY_AUTH.put('cred:c1', JSON.stringify({ sites, label: 'iPhone' }));
  // The Shelf must never touch GitHub: any fetch is a test failure.
  globalThis.fetch = async (u) => { throw new Error('unexpected fetch ' + u); };
  env.WRITES = fakeWrites(env);
  return env;
}
const call = (env, path, { method = 'POST', body, session = 'tok' } = {}) =>
  worker.fetch(new Request('https://w.dev' + path, {
    method,
    headers: { Origin: ORIGIN, 'X-Sync-Key': 'k', 'Content-Type': 'application/json', ...(session ? { 'X-Session': session } : {}) },
    body: JSON.stringify(body),
  }), env);

const zelda = { t: 'The Legend of Zelda', p: 'nes', f: 'physical' };

await test('reading the shelf needs Face ID', async () => {
  const env = await setup();
  const r = await call(env, '/shelf', { method: 'GET', session: null });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).locked, true);
});

await test('a device without this site may not read it', async () => {
  const env = await setup({ sites: ['steph'] });
  assert.equal((await call(env, '/shelf', { method: 'GET' })).status, 403);
});

await test('an empty shelf reads as no copies', async () => {
  const env = await setup();
  const r = await call(env, '/shelf', { method: 'GET' });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).copies, []);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

await test('legacy shelf saves with omitted and null bases update the same copy', async () => {
  const env = await setup();
  const copy = { ...zelda, id: 'c00000001' };
  const initial = { v: 1, updatedAt: '2026-01-01T00:00:00.000Z', copies: [copy], skip: [] };
  await env.SHELF.put('shelf', JSON.stringify(initial));
  const first = await call(env, '/shelf/save', { body: { copy: { ...copy, n: 'first' } } });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).copies[0].n, 'first');
  const last = await call(env, '/shelf/save', { body: { copy: { ...copy, n: 'last' }, base: null } });
  assert.equal(last.status, 200);
  assert.deepEqual((await env.SHELF.get('shelf', 'json')).copies.map(c => c.n), ['last']);
});

await test('concurrent shelf saves conflict and retry without losing either change', async () => {
  const env = await setup();
  const base = '2026-01-01T00:00:00.000Z';
  await env.SHELF.put('shelf', JSON.stringify({ v: 1, updatedAt: base, copies: [], skip: [] }));
  const add = (t, base) => call(env, '/shelf/save', { body: { copy: { ...zelda, t }, base } });
  const results = await Promise.all([add('One', base), add('Two', base)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const current = await results.find(r => r.ok).json();
  assert.deepEqual(await results.find(r => !r.ok).json(), current);
  assert.ok(current.updatedAt);
  const del = await call(env, '/shelf/delete', { body: { id: current.copies[0].id, base } });
  assert.equal(del.status, 409);
  const skip = await call(env, '/shelf/skip', { body: { g: 1, on: true, base } });
  assert.equal(skip.status, 409);
  assert.equal(env.SHELF.m.size, 3, 'only the live shelf, one history entry and its TTL');
  const retry = await add(current.copies[0].t === 'One' ? 'Two' : 'One', current.updatedAt);
  assert.equal(retry.status, 200);
  const next = await retry.json();
  assert.deepEqual(next.copies.map(c => c.t).sort(), ['One', 'Two']);
  assert.deepEqual(await env.SHELF.get('hist:' + next.updatedAt, 'json'), current);
  assert.equal((await env.SHELF.get('__opts:hist:' + next.updatedAt, 'json')).expirationTtl, 30 * 86400);
});

await test('a lagging KV read cannot roll back an acknowledged save, even after restart', async () => {
  const env = await setup();
  const current = await (await call(env, '/shelf/save', { body: { copy: zelda } })).json();
  const get = env.SHELF.get;
  env.SHELF.get = async () => null;
  const stale = () => call(env, '/shelf/skip', { body: { g: 42, on: true, base: '' } });
  const conflict = await stale();
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), current);
  env.WRITES.restart();
  assert.equal((await stale()).status, 503);
  env.SHELF.get = get;
  assert.deepEqual(await get('shelf', 'json'), current);
  assert.equal((await stale()).status, 409);
});

await test('save adds a copy with a fresh id and date, read returns it', async () => {
  const env = await setup();
  const s = await (await call(env, '/shelf/save', { body: { copy: zelda } })).json();
  assert.equal(s.copies.length, 1);
  assert.match(s.copies[0].id, /^c[0-9a-f]{8}$/);
  assert.match(s.copies[0].add, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(s.copies[0].k, 'game');
  const r = await (await call(env, '/shelf', { method: 'GET' })).json();
  assert.deepEqual(r.copies, s.copies);
});

await test('save with an existing id edits it in place and keeps its added date', async () => {
  const env = await setup();
  const a = (await (await call(env, '/shelf/save', { body: { copy: zelda } })).json()).copies[0];
  const s = await (await call(env, '/shelf/save', { body: { copy: { ...a, f: 'digital', add: '2030-01-01', n: 'gold cart' } } })).json();
  assert.equal(s.copies.length, 1);
  assert.equal(s.copies[0].f, 'digital');
  assert.equal(s.copies[0].n, 'gold cart');
  assert.equal(s.copies[0].add, a.add);
});

await test('every write keeps the previous shelf for 30 days', async () => {
  const env = await setup();
  const a = (await (await call(env, '/shelf/save', { body: { copy: zelda } })).json()).copies[0];
  await call(env, '/shelf/delete', { body: { id: a.id } });
  const hist = [...env.SHELF.m.keys()].filter((k) => k.startsWith('hist:'));
  assert.equal(hist.length, 1, 'first save has nothing before it; the delete keeps the one-copy shelf');
  assert.equal(JSON.parse(env.SHELF.m.get(hist[0])).copies.length, 1);
  assert.equal(JSON.parse(env.SHELF.m.get('__opts:' + hist[0])).expirationTtl, 30 * 86400);
});

await test('delete removes the copy; an unknown id is a 404', async () => {
  const env = await setup();
  const a = (await (await call(env, '/shelf/save', { body: { copy: zelda } })).json()).copies[0];
  assert.equal((await call(env, '/shelf/delete', { body: { id: 'c00000000' } })).status, 404);
  const s = await (await call(env, '/shelf/delete', { body: { id: a.id } })).json();
  assert.deepEqual(s.copies, []);
});

await test('writes need Face ID', async () => {
  const env = await setup();
  assert.equal((await call(env, '/shelf/save', { body: { copy: zelda }, session: 'wrong' })).status, 401);
  assert.equal(env.SHELF.m.size, 0);
});

await test('bad copies are refused with a 400 and nothing is written', async () => {
  const env = await setup();
  for (const copy of [{}, { ...zelda, p: 'atari' }, { ...zelda, f: 'boxed' }, { ...zelda, t: ' ' },
    { ...zelda, k: 'toy' }, { ...zelda, id: 'x1' }, { ...zelda, igdb: -3 }, { ...zelda, add: 'today' }]) {
    assert.equal((await call(env, '/shelf/save', { body: { copy } })).status, 400, JSON.stringify(copy));
  }
  assert.equal(env.SHELF.m.size, 0);
});

await test('cleanCopy keeps a valid IGDB cover id and rejects anything else', () => {
  assert.equal(cleanCopy({ ...zelda, cv: 'co1uii' }).cv, 'co1uii');
  assert.throws(() => cleanCopy({ ...zelda, cv: 'https://evil/x.jpg' }), /cv must be/);
  assert.throws(() => cleanCopy({ ...zelda, cv: 7 }), /cv must be/);
});

await test('cleanCopy drops unknown keys and trims text', () => {
  assert.deepEqual(cleanCopy({ ...zelda, t: '  Zelda ', n: ' x ', evil: 1 }), { t: 'Zelda', p: 'nes', f: 'physical', k: 'game', n: 'x' });
});

await test('a Worker without the SHELF binding answers 503, not a crash', async () => {
  const env = await setup();
  delete env.SHELF;
  assert.equal((await call(env, '/shelf', { method: 'GET' })).status, 503);
});

await test('skip marks a tracked game as not owned, and un-skip clears it', async () => {
  const env = await setup();
  let s = await (await call(env, '/shelf/skip', { body: { g: 42, on: true } })).json();
  assert.deepEqual(s.skip, [42]);
  s = await (await call(env, '/shelf/skip', { body: { g: 42, on: true } })).json();
  assert.deepEqual(s.skip, [42], 'skipping twice is a no-op');
  s = await (await call(env, '/shelf/save', { body: { copy: zelda } })).json();
  assert.deepEqual(s.skip, [42], 'saving a copy keeps the skip list');
  s = await (await call(env, '/shelf/skip', { body: { g: 42, on: false } })).json();
  assert.deepEqual(s.skip, []);
  assert.equal((await call(env, '/shelf/skip', { body: { g: 'x', on: true } })).status, 400);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
