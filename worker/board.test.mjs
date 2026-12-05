// The private board (board.mjs) through the real Worker, offline: KV is an in-memory stand-in and
// a Face ID session is seeded straight into it the way auth.mjs stores one (sess:<sha256 hex>).
import worker from './index.mjs';
import { cleanCard, titleFromHtml } from './board.mjs';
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
  // The board must never touch GitHub: any fetch is a test failure (the title test swaps its own in).
  globalThis.fetch = async (u) => { throw new Error('unexpected fetch ' + u); };
  return env;
}
const call = (env, path, { method = 'POST', body, session = 'tok' } = {}) =>
  worker.fetch(new Request('https://w.dev' + path, {
    method,
    headers: { Origin: ORIGIN, 'X-Sync-Key': 'k', 'Content-Type': 'application/json', ...(session ? { 'X-Session': session } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);


const save = (env, card) => call(env, '/board/save', { body: { card } });

await test('reading the board needs Face ID', async () => {
  const env = await setup();
  const r = await call(env, '/board', { method: 'GET', session: null });
  assert.equal(r.status, 401);
});

await test('a device without this site may not read or write it', async () => {
  const env = await setup({ sites: ['steph'] });
  assert.equal((await call(env, '/board', { method: 'GET' })).status, 403);
  assert.equal((await save(env, { t: 'x' })).status, 403);
});

await test('an empty board reads as no cards', async () => {
  const env = await setup();
  const d = await (await call(env, '/board', { method: 'GET' })).json();
  assert.deepEqual(d.cards, []);
});

await test('a pasted link lands in the inbox with an id, dates and top order', async () => {
  const env = await setup();
  await save(env, { t: 'First', url: 'https://github.com/a/b' });
  const d = await (await save(env, { t: 'DS Forever', url: 'https://github.com/x/y/releases', dev: 'thor' })).json();
  assert.equal(d.cards.length, 2);
  const c = d.cards.find((x) => x.t === 'DS Forever');
  assert.match(c.id, /^b[0-9a-f]{8}$/);
  assert.equal(c.col, 'inbox'); assert.equal(c.src, 'me'); assert.equal(c.dev, 'thor');
  assert.match(c.add, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(c.o < d.cards.find((x) => x.t === 'First').o, 'newest is on top');
});

await test('moving a card keeps its id and added date and stamps the move', async () => {
  const env = await setup();
  const c = (await (await save(env, { t: 'Starship', add: '2024-12-31' })).json()).cards[0];
  const d = await (await save(env, { ...c, col: 'tinker', o: 5 })).json();
  assert.equal(d.cards.length, 1);
  assert.equal(d.cards[0].id, c.id); assert.equal(d.cards[0].col, 'tinker'); assert.equal(d.cards[0].add, '2024-12-31');
  assert.equal(d.cards[0].o, 5);
});

await test('a Thor find saved twice by key stays one card', async () => {
  const env = await setup();
  await save(env, { t: 'RetroDS', src: 'thor', key: 'ra:retrods', col: 'want' });
  const d = await (await save(env, { t: 'RetroDS', src: 'thor', key: 'ra:retrods', col: 'tinker' })).json();
  assert.equal(d.cards.length, 1); assert.equal(d.cards[0].col, 'tinker');
});

await test('delete removes the card and keeps a history copy', async () => {
  const env = await setup();
  const c = (await (await save(env, { t: 'Gone soon' })).json()).cards[0];
  const d = await (await call(env, '/board/delete', { body: { id: c.id } })).json();
  assert.deepEqual(d.cards, []);
  assert.ok([...env.SHELF.m.keys()].some((k) => k.startsWith('bhist:')));
  assert.equal(env.SHELF.m.has('shelf'), false, 'never touches the Shelf document');
});

await test('bad cards are refused with a reason', async () => {
  assert.throws(() => cleanCard({ t: '' }), /title/);
  assert.throws(() => cleanCard({ t: 'x', col: 'later' }), /col/);
  assert.throws(() => cleanCard({ t: 'x', url: 'javascript:alert(1)' }), /url/);
  assert.throws(() => cleanCard({ t: 'x', dev: 'gameboy' }), /dev/);
  const env = await setup();
  assert.equal((await save(env, { t: 'x', id: 'b00000000' })).status, 404);
});

await test('unknown keys are dropped', async () => {
  assert.deepEqual(cleanCard({ t: ' Hi ', evil: 1, col: 'want' }), { t: 'Hi', col: 'want', src: 'me' });
});

await test('a page title comes from og:title, else <title>, entities decoded', async () => {
  assert.equal(titleFromHtml('<meta property="og:title" content="Release v1.5 &amp; more"><title>x</title>'), 'Release v1.5 & more');
  assert.equal(titleFromHtml('<title>\n  Pok&#233;mon Rowe \n</title>'), 'Pokémon Rowe');
  assert.equal(titleFromHtml('<p>nothing</p>'), null);
});

await test('/board/title fetches the page, and a dead link is just null', async () => {
  const env = await setup();
  globalThis.fetch = async () => new Response('<title>GBA DS 1.5</title>', { headers: { 'content-type': 'text/html' } });
  assert.deepEqual(await (await call(env, '/board/title', { body: { url: 'https://example.com/a' } })).json(), { title: 'GBA DS 1.5' });
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.deepEqual(await (await call(env, '/board/title', { body: { url: 'https://example.com/b' } })).json(), { title: null });
  assert.equal((await call(env, '/board/title', { body: { url: 'file:///etc/passwd' } })).status, 400);
});

console.log(`\n${pass}/${pass + fail} passing`);
if (fail) process.exit(1);
