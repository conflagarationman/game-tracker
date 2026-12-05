// The Shelf: what Jonny owns (physical and non-Steam digital copies, consoles, accessories).
//
// Private on purpose. This repo and its pages are public, so ownership never goes in games.json
// or any committed file (Jonny's call, 2026-11-29). It lives in its own KV namespace (binding
// SHELF) as one JSON document, and every route here, reads included, needs a Face ID session for
// this site. A visitor without one gets 401 and the page shows nothing.
//
// Steam ownership is NOT stored here: library.json (the daily sync) already lists every owned
// Steam game, so the page merges the two for "Do I own it?".
//
// GET  /shelf          -> {v, updatedAt, copies: [...]}
// POST /shelf/save     body: {copy} -> adds it (no id, or an id not on the shelf) or patches the
//                      copy with that id. Answers the whole shelf.
// POST /shelf/delete   body: {id} -> removes that copy. Answers the whole shelf.
// POST /shelf/skip     body: {g, on} -> marks tracker game g as "don't own it" (on: true) so the
//                      page's "Tracked, not on your shelf" list stops asking, or clears that
//                      (on: false). Kept in the document's `skip` list of tracker ids.
//
// Safety net, since KV has no git history: before every write the previous document is kept
// under hist:<ISO time> for 30 days, and Beast copies the live document nightly
// (~/shelf-tools/backup.sh). One person edits this, so last write wins; KV is eventually
// consistent across locations (up to ~60 s), which is why every write answers the new document
// and the page uses that instead of reading again.

export const SHELF_KEY = 'shelf';
const HIST_TTL = 30 * 86400;

export const SHELF_PLATFORMS = new Set([
  'switch', 'switch2', 'wiiu', 'wii', 'gc', 'n64', 'snes', 'nes', 'gb', 'gbc', 'gba', 'ds', '3ds',
  'ps5', 'ps4', 'ps3', 'ps2', 'ps1', 'psp', 'vita', 'xsx', 'xone', 'x360', 'xbox',
  'genesis', 'pc', 'mobile', 'other',
]);
const FORMATS = new Set(['physical', 'digital']);
const KINDS = new Set(['game', 'hardware', 'accessory']);
const ID = /^c[0-9a-f]{8}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const httpError = (message, status) => Object.assign(new Error(message), { status });
const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

// Checks one copy and returns it cleaned (only known keys, trimmed), or throws a 400.
export function cleanCopy(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw httpError('copy must be an object', 400);
  if (!str(c.t, 200)) throw httpError('title (t) is required, up to 200 characters', 400);
  if (!SHELF_PLATFORMS.has(c.p)) throw httpError(`platform (p) must be one of: ${[...SHELF_PLATFORMS].join(', ')}`, 400);
  if (!FORMATS.has(c.f)) throw httpError('format (f) must be physical or digital', 400);
  const k = c.k == null ? 'game' : c.k;
  if (!KINDS.has(k)) throw httpError('kind (k) must be game, hardware or accessory', 400);
  const out = { t: c.t.trim(), p: c.p, f: c.f, k };
  if (c.id != null) { if (!ID.test(c.id)) throw httpError('id must look like c1a2b3c4d', 400); out.id = c.id; }
  if (c.igdb != null) { if (!Number.isInteger(c.igdb) || c.igdb <= 0) throw httpError('igdb must be a positive integer', 400); out.igdb = c.igdb; }
  if (c.g != null) { if (!Number.isInteger(c.g) || c.g <= 0) throw httpError('g (tracker game id) must be a positive integer', 400); out.g = c.g; }
  if (c.ed != null && c.ed !== '') { if (!str(c.ed, 120)) throw httpError('edition (ed) is up to 120 characters', 400); out.ed = c.ed.trim(); }
  if (c.n != null && c.n !== '') { if (!str(c.n, 500)) throw httpError('note (n) is up to 500 characters', 400); out.n = c.n.trim(); }
  if (c.add != null) { if (typeof c.add !== 'string' || !DATE.test(c.add)) throw httpError('add must be YYYY-MM-DD', 400); out.add = c.add; }
  if (c.src != null) { if (!str(c.src, 20)) throw httpError('src is up to 20 characters', 400); out.src = c.src; }
  // cv: the IGDB cover image id (images.igdb.com/.../<cv>.jpg), shown when a spine is pulled out.
  if (c.cv != null) { if (typeof c.cv !== 'string' || !/^[a-z0-9]{3,24}$/.test(c.cv)) throw httpError('cv must be an IGDB image id', 400); out.cv = c.cv; }
  return out;
}

const empty = () => ({ v: 1, updatedAt: null, copies: [], skip: [] });

export async function readShelf(env) {
  if (!env.SHELF) throw httpError('the shelf is not set up on this server', 503);
  return (await env.SHELF.get(SHELF_KEY, 'json')) || empty();
}

async function writeShelf(env, prev, copies, now, skip = prev.skip || []) {
  const at = now.toISOString();
  if (prev.updatedAt) await env.SHELF.put('hist:' + at, JSON.stringify(prev), { expirationTtl: HIST_TTL });
  const next = { v: 1, updatedAt: at, copies, skip };
  await env.SHELF.put(SHELF_KEY, JSON.stringify(next));
  return next;
}

function newId(taken) {
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(4));
    const id = 'c' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (!taken.has(id)) return id;
  }
}

export async function saveCopy(env, body, now = new Date()) {
  const copy = cleanCopy(body && body.copy);
  const shelf = await readShelf(env);
  const copies = [...shelf.copies];
  const idx = copy.id ? copies.findIndex((c) => c.id === copy.id) : -1;
  if (idx >= 0) {
    copies[idx] = { ...copy, add: copies[idx].add || copy.add };
  } else {
    if (copies.length >= 5000) throw httpError('the shelf is full (5,000 copies)', 400);
    copies.push({ ...copy, id: copy.id || newId(new Set(copies.map((c) => c.id))), add: copy.add || now.toISOString().slice(0, 10) });
  }
  return writeShelf(env, shelf, copies, now);
}

export async function deleteCopy(env, body, now = new Date()) {
  const id = body && body.id;
  if (typeof id !== 'string' || !ID.test(id)) throw httpError('id must look like c1a2b3c4d', 400);
  const shelf = await readShelf(env);
  if (!shelf.copies.some((c) => c.id === id)) throw httpError(`no copy with id ${id}`, 404);
  return writeShelf(env, shelf, shelf.copies.filter((c) => c.id !== id), now);
}

export async function skipGame(env, body, now = new Date()) {
  const g = body && body.g, on = body && body.on;
  if (!Number.isInteger(g) || g <= 0) throw httpError('g (tracker game id) must be a positive integer', 400);
  if (typeof on !== 'boolean') throw httpError('on must be true or false', 400);
  const shelf = await readShelf(env);
  const skip = new Set(shelf.skip || []);
  if (skip.has(g) === on) return { ...shelf, skip: [...skip] };
  if (on) skip.add(g); else skip.delete(g);
  return writeShelf(env, shelf, shelf.copies, now, [...skip].sort((a, b) => a - b));
}
