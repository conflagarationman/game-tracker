// The second-screen companion (companion.mjs) through the real Worker, offline: KV and the write
// object are in-memory stand-ins, and RetroAchievements and Steam are a table of canned answers.
import worker from './index.mjs';
import { clearLiveCache } from './companion.mjs';
import { fakeWrites } from './fake-writes.mjs';
import assert from 'node:assert/strict';

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};
const ORIGIN = 'https://family-holocron.pages.dev';
const kv = () => { const m = new Map(); return { m,
  async get(k, type) { const v = m.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
  async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } }; };
const hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

const KEYS = { RA_USER: 'me', RA_API_KEY: 'ra-hush', STEAM_ID: '1', STEAM_API_KEY: 'steam-hush' };
async function setup({ keys = KEYS, answers = {}, sites = ['games'] } = {}) {
  clearLiveCache();
  const env = { REPO: 'x/y', BRANCH: 'main', GITHUB_TOKEN: 'fake', SYNC_KEY: 'k', ALLOWED_ORIGINS: ORIGIN, REQUIRE_AUTH: 'true',
    RP_ID: 'family-holocron.pages.dev', RP_ORIGIN: ORIGIN, SITE: 'games', AUTH_SECRET: 'x', FAMILY_AUTH: kv(), SHELF: kv(), ...keys };
  await env.FAMILY_AUTH.put('sess:' + await hex('tok'), JSON.stringify({ cred: 'c1' }));
  await env.FAMILY_AUTH.put('cred:c1', JSON.stringify({ sites, label: 'Thor' }));
  env.WRITES = fakeWrites(env);
  env.asked = [];
  globalThis.fetch = async (u) => {
    const url = new URL(u), k = Object.keys(answers).find((x) => url.pathname.includes(x));
    env.asked.push(url);
    if (!k) throw new Error('unexpected fetch ' + url);
    const a = typeof answers[k] === 'function' ? answers[k](url) : answers[k];
    return a instanceof Response ? a : Response.json(a);
  };
  return env;
}
const call = (env, path, { body, session = 'tok' } = {}) => worker.fetch(new Request('https://w.dev' + path, {
  method: body ? 'POST' : 'GET',
  headers: { Origin: ORIGIN, 'X-Sync-Key': 'k', 'Content-Type': 'application/json', ...(session ? { 'X-Session': session } : {}) },
  body: body && JSON.stringify(body) }), env);

const RA = {
  API_GetUserRecentlyPlayedGames: [{ GameID: 2816, Title: 'Red Rescue Team', ConsoleName: 'Game Boy Advance', LastPlayed: '2026-12-22 04:30:33' }],
  API_GetUserProfile: { LastGameID: 2816, RichPresenceMsg: 'Rescue Team Base' },
  API_GetGameInfoAndUserProgress: { ID: 2816, Title: 'Red Rescue Team', ImageBoxArt: '/Images/012345.png', NumDistinctPlayers: 200, UserTotalPlaytime: 5400, Achievements: {
    1: { Title: 'Got it', Description: 'd', NumAwarded: 150, DateEarned: '2026-12-22 04:00:00', DateEarnedHardcore: '2026-12-22 04:00:00' },
    4: { Title: 'Softcore only', Description: 'd4', NumAwarded: 10, DateEarned: '2026-12-22 04:00:00' },
    2: { Title: 'Common', Description: 'd2', NumAwarded: 100, type: 'missable' },
    3: { Title: 'Rare', Description: 'd3', NumAwarded: 2 } } },
};
const STEAM = {
  GetPlayerSummaries: { response: { players: [{ gameid: '1634860', gameextrainfo: "Minishoot' Adventures" }] } },
  GetPlayerAchievements: { playerstats: { gameName: 'Minishoot', achievements: [{ apiname: 'a', name: 'A', description: 'x', achieved: 1 }, { apiname: 'b', name: 'B', description: '', achieved: 0 }] } },
  GetGlobalAchievementPercentages: { achievementpercentages: { achievements: [{ name: 'a', percent: '80' }, { name: 'b', percent: '12.34' }] } },
};
const note = (env, body) => call(env, '/companion/note', { body });

await test('everything here needs Face ID for this site, reads included', async () => {
  const env = await setup({ answers: { ...RA, ...STEAM } });
  for (const p of ['/companion', '/companion/live']) assert.equal((await call(env, p, { session: null })).status, 401, p);
  for (const p of ['/companion/note', '/companion/forget']) assert.equal((await call(env, p, { session: null, body: { key: 'id:1', t: 'T', x: 'x' } })).status, 401, p);
  assert.ok((await call(await setup({ sites: ['steph'] }), '/companion')).status >= 400);
  assert.equal(env.asked.length, 0, 'a locked visitor must not spend an API call');
});
await test('a note is added, ticked, reopened and removed, and the one before is kept', async () => {
  const env = await setup();
  let d = await (await note(env, { key: 'id:13', t: 'Seasons', x: '  Need the hookshot ' })).json();
  const n = d.games['id:13'].notes[0];
  assert.equal(n.x, 'Need the hookshot'); assert.match(n.id, /^n[0-9a-f]{8}$/);
  d = await (await note(env, { key: 'id:13', t: 'Seasons', x: 'Second' })).json();
  assert.deepEqual(d.games['id:13'].notes.map((x) => x.x), ['Second', 'Need the hookshot']);
  d = await (await note(env, { key: 'id:13', t: 'Seasons', id: n.id, x: n.x, done: true })).json();
  assert.equal(d.games['id:13'].notes[1].done, true); assert.equal(d.games['id:13'].notes[1].at, n.at);
  d = await (await note(env, { key: 'id:13', t: 'Seasons', id: n.id, x: n.x, done: false })).json();
  assert.equal(d.games['id:13'].notes[1].done, undefined);
  for (const x of d.games['id:13'].notes) d = await (await call(env, '/companion/forget', { body: { key: 'id:13', id: x.id } })).json();
  assert.deepEqual(d.games, {});
  assert.deepEqual((await (await call(env, '/companion')).json()).games, {});
  assert.ok([...env.SHELF.m.keys()].some((k) => k.startsWith('cnhist:')));
});
await test('two notes sent at once both land', async () => {
  const env = await setup();
  await Promise.all([note(env, { key: 'ra:2816', t: 'R', x: 'one' }), note(env, { key: 'ra:2816', t: 'R', x: 'two' })]);
  assert.equal((await (await call(env, '/companion')).json()).games['ra:2816'].notes.length, 2);
});
await test('bad notes are refused', async () => {
  const env = await setup(), ok = { key: 'id:1', t: 'T', x: 'x' };
  for (const bad of [{ key: '__proto__' }, { key: 'id:0' }, { key: 'psn:abc' }, { t: '' }, { x: ' ' }, { x: 'a'.repeat(1001) }, { done: 'yes' }, { id: 'zzz' }]) assert.equal((await note(env, { ...ok, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await note(env, { ...ok, id: 'n00000000' })).status, 404);
  assert.equal((await call(env, '/companion/forget', { body: { key: 'id:1', id: 'n00000000' } })).status, 404);
});
await test('live says what is running, with the locked list and his time', async () => {
  const env = await setup({ answers: { ...RA, ...STEAM } });
  const r = await (await call(env, '/companion/live?src=ra&ref=2816')).json();
  assert.deepEqual(r.now.ra, { ref: 2816, title: 'Red Rescue Team', console: 'Game Boy Advance', at: '2026-12-22T04:30:33.000Z', where: 'Rescue Team Base' });
  assert.equal(r.now.steam.ref, 1634860);
  assert.deepEqual(r.game.n, [1, 4]); assert.equal(r.game.mins, 90);
  assert.equal(r.game.box, '/Images/012345.png');
  assert.deepEqual(r.game.left, [{ n: 'Common', d: 'd2', pct: 50, miss: 1 }, { n: 'Rare', d: 'd3', pct: 1 }, { n: 'Softcore only', d: 'd4', pct: 5, soft: 1 }]);
  assert.deepEqual([r.off, r.failed], [[], []]);
});
await test('a Steam game: rarity joined, the blank one marked hidden, no playtime claimed', async () => {
  const env = await setup({ answers: { ...RA, ...STEAM } });
  const { game } = await (await call(env, '/companion/live?src=steam&ref=1634860')).json();
  assert.deepEqual(game.left, [{ n: 'B', pct: 12.3, h: 1 }]); assert.equal(game.mins, null);
});
await test('a Steam game with no achievements is an empty list, not a failure', async () => {
  let error = 'Requested app has no stats';
  const env = await setup({ answers: { ...RA, ...STEAM, GetPlayerAchievements: () => Response.json({ playerstats: { success: false, error } }, { status: 400 }) } });
  const r = await (await call(env, '/companion/live?src=steam&ref=5')).json();
  assert.deepEqual([r.game.n, r.failed], [[0, 0], []]);
  error = 'Profile is not public'; clearLiveCache();
  const log = console.log; console.log = () => {};
  const bad = await (await call(env, '/companion/live?src=steam&ref=5')).json(); console.log = log;
  assert.deepEqual([bad.game, bad.gameFailed, bad.failed], [null, true, []]);
});
await test('no keys set: says so and calls nobody', async () => {
  const env = await setup({ keys: {} });
  const r = await (await call(env, '/companion/live?src=ra&ref=2816')).json();
  assert.deepEqual(r, { now: { ra: null, steam: null }, off: ['ra', 'steam'], failed: [], game: null, gameFailed: false });
  assert.equal(env.asked.length, 0);
});
await test('one source down leaves the other working, and no key ever leaks', async () => {
  const logs = [], log = console.log; console.log = (m) => logs.push(String(m));
  let text;
  try {
    const env = await setup({ answers: { ...STEAM, API_: (u) => { throw new Error('boom ' + u); } } });
    text = await (await call(env, '/companion/live?src=ra&ref=2816')).text();
  } finally { console.log = log; }
  const r = JSON.parse(text);
  assert.deepEqual(r.failed, ['ra']); assert.equal(r.now.steam.ref, 1634860); assert.deepEqual([r.game, r.gameFailed], [null, true]);
  assert.ok(!/hush/.test(text + logs.join())); assert.ok(logs.length);
});
await test('quick repeats share one answer, a failure is not remembered', async () => {
  let down = true;
  const env = await setup({ answers: { ...RA, ...STEAM, API_GetUserRecentlyPlayedGames: () => down ? new Response('', { status: 500 }) : RA.API_GetUserRecentlyPlayedGames } });
  const log = console.log; console.log = () => {};
  const a = await (await call(env, '/companion/live')).json(); console.log = log;
  assert.deepEqual(a.failed, ['ra']); down = false;
  assert.equal((await (await call(env, '/companion/live')).json()).now.ra.ref, 2816);
  const n = env.asked.length; await call(env, '/companion/live'); assert.equal(env.asked.length, n);
});
await test('a made-up source or ref is refused', async () => {
  const env = await setup({ answers: { ...RA, ...STEAM } });
  for (const q of ['src=psn&ref=1', 'src=ra', 'src=ra&ref=1.5', 'src=steam&ref=abc', 'src=&ref=1']) assert.equal((await call(env, '/companion/live?' + q)).status, 400, q);
});
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
