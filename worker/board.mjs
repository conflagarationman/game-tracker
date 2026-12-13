// The board ("Hey! Listen!"): Jonny's pile of ROM hacks, ports, mods and setup links, as kanban
// cards. It replaced the gaming project in Todoist and sits beside Thor Watch's finds.
//
// Private like the Shelf: ROM and modding links don't belong in this public repo, so the board is
// one JSON document in the SHELF KV namespace under its own key, and every route, reads included,
// needs a Face ID session for this site.
//
// GET  /board          -> {v, updatedAt, cards: [...]}
// POST /board/save     body: {card} -> adds it (no id) or patches the card with that id. A Thor
//                      card (src "thor") with no id but a key already on the board patches that
//                      one instead, so a Thor find can never land twice. Answers the whole board.
// POST /board/delete   body: {id} -> removes that card. Answers the whole board.
// POST /board/title    body: {url} -> {title}: the page's own title (og:title, else <title>), so a
//                      pasted link gets a real name. null when the site won't say.
//
// Same safety net as the Shelf: the previous document is kept under bhist:<ISO time> for 30 days
// before every write, and Beast copies the live one nightly. Writes can include base, the
// updatedAt they were based on. TrackerWrites checks non-null bases before each mutation.

export const BOARD_KEY = 'board';
const HIST_TTL = 30 * 86400;

export const COLS = ['inbox', 'want', 'tinker', 'done', 'nope'];
export const DEVICES = ['thor', 'deck', 'miyoo', 'wiiu', 'switch', 'pc', 'other'];
const SRCS = new Set(['me', 'thor', 'todoist']);
const ID = /^b[0-9a-f]{8}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const httpError = (message, status) => Object.assign(new Error(message), { status });
const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isUrl = (v) => { try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; } };

// Checks one card and returns it cleaned (only known keys, trimmed), or throws a 400.
export function cleanCard(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw httpError('card must be an object', 400);
  if (!str(c.t, 300)) throw httpError('title (t) is required, up to 300 characters', 400);
  const col = c.col == null ? 'inbox' : c.col;
  if (!COLS.includes(col)) throw httpError(`col must be one of: ${COLS.join(', ')}`, 400);
  const out = { t: c.t.trim(), col };
  if (c.id != null) { if (!ID.test(c.id)) throw httpError('id must look like b1a2b3c4d', 400); out.id = c.id; }
  if (c.url != null && c.url !== '') { if (typeof c.url !== 'string' || c.url.length > 2000 || !isUrl(c.url)) throw httpError('url must be an http(s) link', 400); out.url = c.url; }
  if (c.dev != null && c.dev !== '') { if (!DEVICES.includes(c.dev)) throw httpError(`dev must be one of: ${DEVICES.join(', ')}`, 400); out.dev = c.dev; }
  if (c.n != null && c.n !== '') { if (typeof c.n !== 'string' || c.n.length > 6000) throw httpError('note (n) is up to 6000 characters', 400); out.n = c.n.trim(); }
  const src = c.src == null ? 'me' : c.src;
  if (!SRCS.has(src)) throw httpError('src must be me, thor or todoist', 400);
  out.src = src;
  if (c.key != null && c.key !== '') { if (!str(c.key, 300)) throw httpError('key is up to 300 characters', 400); out.key = c.key; }
  for (const k of ['add', 'mv']) if (c[k] != null) { if (typeof c[k] !== 'string' || !DATE.test(c[k])) throw httpError(`${k} must be YYYY-MM-DD`, 400); out[k] = c[k]; }
  if (c.o != null) { if (typeof c.o !== 'number' || !Number.isFinite(c.o)) throw httpError('o (order) must be a number', 400); out.o = c.o; }
  return out;
}

const empty = () => ({ v: 1, updatedAt: null, cards: [] });

export async function readBoard(env) {
  if (!env.SHELF) throw httpError('the board is not set up on this server', 503);
  return (await env.SHELF.get(BOARD_KEY, 'json')) || empty();
}

async function writeBoard(env, prev, cards, now) {
  const at = now.toISOString();
  if (prev.updatedAt) await env.SHELF.put('bhist:' + at, JSON.stringify(prev), { expirationTtl: HIST_TTL });
  const next = { v: 1, updatedAt: at, cards };
  await env.SHELF.put(BOARD_KEY, JSON.stringify(next));
  return next;
}

function newId(taken) {
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(4));
    const id = 'b' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (!taken.has(id)) return id;
  }
}

export async function saveCard(env, body, board, now) {
  const card = cleanCard(body && body.card);
  const cards = [...board.cards];
  const today = now.toISOString().slice(0, 10);
  let idx = card.id ? cards.findIndex((c) => c.id === card.id) : -1;
  if (card.id && idx < 0) throw httpError(`no card with id ${card.id}`, 404);
  if (idx < 0 && card.src === 'thor' && card.key) idx = cards.findIndex((c) => c.src === 'thor' && c.key === card.key);
  if (idx >= 0) {
    const old = cards[idx];
    cards[idx] = { ...card, id: old.id, add: old.add || card.add || today, mv: old.col !== card.col ? today : (old.mv || card.mv) };
  } else {
    if (cards.length >= 3000) throw httpError('the board is full (3,000 cards)', 400);
    const inCol = cards.filter((c) => c.col === card.col);
    cards.push({ ...card, id: newId(new Set(cards.map((c) => c.id))), add: card.add || today, mv: today,
      o: card.o ?? (inCol.length ? Math.min(...inCol.map((c) => c.o ?? 0)) - 1 : 0) });   // new cards go on top
  }
  return writeBoard(env, board, cards, now);
}

export async function deleteCard(env, body, board, now) {
  const id = body && body.id;
  if (typeof id !== 'string' || !ID.test(id)) throw httpError('id must look like b1a2b3c4d', 400);
  if (!board.cards.some((c) => c.id === id)) throw httpError(`no card with id ${id}`, 404);
  return writeBoard(env, board, board.cards.filter((c) => c.id !== id), now);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m));

// The page's own title, from its first ~300 KB. Best effort: any failure is just null.
export function titleFromHtml(html) {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*>/i);
  const content = og && og[0].match(/content=["']([^"']*)["']/i);
  const raw = (content && content[1]) || ((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1]) || '';
  const t = decode(raw).replace(/\s+/g, ' ').trim();
  return t && t.length <= 300 ? t : null;
}

export async function linkTitle(body) {
  const url = body && body.url;
  if (typeof url !== 'string' || url.length > 2000 || !isUrl(url)) throw httpError('url must be an http(s) link', 400);
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(6000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; game-tracker link titles)', Accept: 'text/html' } });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return { title: null };
    const reader = r.body.getReader(); let html = '', got = 0;
    while (got < 300000) { const { done, value } = await reader.read(); if (done) break; got += value.length; html += new TextDecoder().decode(value); }
    try { reader.cancel(); } catch {}
    return { title: titleFromHtml(html) };
  } catch { return { title: null }; }
}
