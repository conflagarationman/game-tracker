// The second-screen companion (../companion.html): what's being played right now, what's still
// locked in it, and Jonny's own notes on where he's stuck. Made for the AYN Thor's bottom screen.
//
// GET  /companion         -> {v, updatedAt, games: {"<key>": {t, notes: [{id, x, at, done?}]}}}
// POST /companion/note    body: {key, t, x, id?, done?} -> adds a note (no id) or changes that one
// POST /companion/forget  body: {key, id} -> removes that note. Both answer the whole document.
// GET  /companion/live    -> {now: {ra, steam}, off: [sources with no key here], failed: [sources that didn't say]}
//      ?src=ra|steam&ref=N   also answers `game`: counts (hardcore ones for ra, with softcore-only
//      unlocks still listed and marked `soft`) and the locked list, fresh from the
//      source, or null with `gameFailed` true. Kept apart from `failed`: a bad list lookup must not
//      hide that he has moved on to another game.
//
// key: "id:<tracker id>", or "ra:<id>" / "steam:<appid>" for a game the tracker doesn't have.
//
// Private like the Shelf, reads included: what he's playing this minute is nobody else's business.
// Notes are one JSON document in the SHELF namespace; the previous copy is kept under
// cnhist:<ISO time> for 30 days, and TrackerWrites runs the writes in order.
//
// Live needs RA_USER + RA_API_KEY and STEAM_ID + STEAM_API_KEY as Worker secrets. They're optional:
// a source with no key is listed in `off` and the page falls back to the daily sync's lists. Upstream
// errors are never passed on as they came, because the request URLs carry the keys.

import { raLocked, steamLocked } from '../scripts/locked.mjs';

export const COMPANION_KEY = 'companion';
const HIST_TTL = 30 * 86400;
const KEY = /^(id|ra|steam):[1-9]\d{0,9}$/;
const ID = /^n[0-9a-f]{8}$/;
const MAX_NOTES = 200, MAX_GAMES = 1000;

const httpError = (message, status) => Object.assign(new Error(message), { status });

// ─── Notes ────────────────────────────────────────────────
export async function readCompanion(env) {
  if (!env.SHELF) throw httpError('notes are not set up on this server', 503);
  return (await env.SHELF.get(COMPANION_KEY, 'json')) || { v: 1, updatedAt: null, games: {} };
}

async function write(env, prev, games, now) {
  const at = now.toISOString();
  if (prev.updatedAt) await env.SHELF.put('cnhist:' + at, JSON.stringify(prev), { expirationTtl: HIST_TTL });
  const next = { v: 1, updatedAt: at, games };
  await env.SHELF.put(COMPANION_KEY, JSON.stringify(next));
  return next;
}

const checkKey = (key) => { if (typeof key !== 'string' || !KEY.test(key)) throw httpError('key must look like id:12, ra:2816 or steam:730', 400); };

function newId(taken) {
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(4));
    const id = 'n' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (!taken.has(id)) return id;
  }
}

export async function saveNote(env, body, doc, now) {
  const { key, t, x, id, done } = body || {};
  checkKey(key);
  if (typeof t !== 'string' || !t.trim() || t.length > 200) throw httpError('title (t) is required, up to 200 characters', 400);
  if (typeof x !== 'string' || !x.trim() || x.length > 1000) throw httpError('note (x) is required, up to 1,000 characters', 400);
  if (done != null && typeof done !== 'boolean') throw httpError('done must be true or false', 400);
  if (id != null && (typeof id !== 'string' || !ID.test(id))) throw httpError('id must look like n1a2b3c4d', 400);
  const old = doc.games[key] || { notes: [] };
  const notes = [...old.notes];
  if (id != null) {
    const i = notes.findIndex((n) => n.id === id);
    if (i < 0) throw httpError(`no note with id ${id}`, 404);
    notes[i] = { id, x: x.trim(), at: notes[i].at, ...((done ?? notes[i].done) ? { done: true } : {}) };
  } else {
    if (notes.length >= MAX_NOTES) throw httpError(`that game already has ${MAX_NOTES} notes`, 400);
    if (!doc.games[key] && Object.keys(doc.games).length >= MAX_GAMES) throw httpError('too many games with notes', 400);
    notes.unshift({ id: newId(new Set(notes.map((n) => n.id))), x: x.trim(), at: now.toISOString(), ...(done ? { done: true } : {}) });
  }
  return write(env, doc, { ...doc.games, [key]: { t: t.trim(), notes } }, now);
}

export async function forgetNote(env, body, doc, now) {
  const { key, id } = body || {};
  checkKey(key);
  const old = doc.games[key];
  if (!old || !old.notes.some((n) => n.id === id)) throw httpError('no such note', 404);
  const games = { ...doc.games }, notes = old.notes.filter((n) => n.id !== id);
  if (notes.length) games[key] = { ...old, notes }; else delete games[key];
  return write(env, doc, games, now);
}

// ─── Live ─────────────────────────────────────────────────
const TTL = 15000, WAIT = 8000;
const cache = new Map();   // per Worker instance: a few quick reloads cost the sources one call
export const clearLiveCache = () => cache.clear();
function once(key, get) {
  const hit = cache.get(key), now = Date.now();
  if (hit && now - hit.at < TTL) return hit.p;
  const p = get();
  p.catch(() => cache.get(key)?.p === p && cache.delete(key));
  if (cache.size > 50) cache.clear();
  cache.set(key, { at: now, p });
  return p;
}

async function getJson(url, what, { allow = [] } = {}) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(WAIT), headers: { 'User-Agent': 'game-tracker' } }); }
  catch { throw httpError(`${what} didn't answer`, 502); }
  if (!res.ok && !allow.includes(res.status)) throw httpError(`${what} answered ${res.status}`, 502);
  try { return await res.json(); } catch { throw httpError(`${what} sent something unreadable`, 502); }
}
function raGet(env, endpoint, params) {
  const url = new URL(`https://retroachievements.org/API/${endpoint}.php`);
  for (const [k, v] of Object.entries({ z: env.RA_USER, y: env.RA_API_KEY, u: env.RA_USER, ...params })) url.searchParams.set(k, v);
  return getJson(url, 'RetroAchievements');
}
function steamGet(env, path, params, opts) {
  const url = new URL(`https://api.steampowered.com/${path}/`);
  for (const [k, v] of Object.entries({ key: env.STEAM_API_KEY, format: 'json', ...params })) url.searchParams.set(k, v);
  return getJson(url, 'Steam', opts);
}

// RetroAchievements dates have no zone and are UTC, as everywhere else in the tracker.
const raTime = (s) => { const t = Date.parse(String(s || '').replace(' ', 'T') + 'Z'); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

async function raNow(env) {
  const [recent, me] = await Promise.all([
    raGet(env, 'API_GetUserRecentlyPlayedGames', { c: 1 }),
    raGet(env, 'API_GetUserProfile', {}).catch(() => null),   // only the "where you are" line
  ]);
  const g = Array.isArray(recent) ? recent[0] : null;
  if (!g || !Number(g.GameID)) return null;
  const where = me && Number(me.LastGameID) === Number(g.GameID) && typeof me.RichPresenceMsg === 'string' ? me.RichPresenceMsg.slice(0, 200) : null;
  return { ref: Number(g.GameID), title: String(g.Title || ''), console: String(g.ConsoleName || ''), at: raTime(g.LastPlayed), ...(where ? { where } : {}) };
}
async function steamNow(env) {
  const d = await steamGet(env, 'ISteamUser/GetPlayerSummaries/v2', { steamids: env.STEAM_ID });
  const p = d?.response?.players?.[0];
  return p && Number(p.gameid) ? { ref: Number(p.gameid), title: String(p.gameextrainfo || '') } : null;
}

async function raGame(env, ref) {
  const g = await raGet(env, 'API_GetGameInfoAndUserProgress', { g: ref });
  if (!g || Number(g.ID) !== ref) throw httpError('RetroAchievements has no such game', 404);
  const all = Object.values(g.Achievements || {}), left = raLocked(g, { hardcore: true });   // the page can count softcore too
  const secs = Number(g.UserTotalPlaytime);
  const box = /^\/Images\/\d+\.png$/.test(g.ImageBoxArt) ? g.ImageBoxArt : null;   // this console's own box; the page links to it there
  return { src: 'ra', ref, title: String(g.Title || ''), n: [all.length - left.length, all.length], left, ...(box ? { box } : {}),
    mins: secs > 0 ? Math.round(secs / 60) : null };
}
async function steamGame(env, ref) {
  // Steam answers 400 "Requested app has no stats" for a game with no achievements: nothing to list,
  // not a failure. Any other refusal is one, or it would wipe a good list.
  const mine = await steamGet(env, 'ISteamUserStats/GetPlayerAchievements/v1', { steamid: env.STEAM_ID, appid: ref, l: 'english' }, { allow: [400] });
  const said = mine?.playerstats || {};
  if (said.success === false && !/no stats/i.test(said.error || '')) throw httpError('Steam refused the achievement list', 502);
  const all = said.achievements || [];
  const pcts = new Map();
  if (all.length) {
    const d = await steamGet(env, 'ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2', { gameid: ref });
    for (const a of d?.achievementpercentages?.achievements || []) pcts.set(a.name, a.percent);
  }
  const left = steamLocked(all, pcts);
  // Steam's own playtime counts ASF card idling, so the page keeps the tracker's corrected hours.
  return { src: 'steam', ref, title: String(mine?.playerstats?.gameName || ''), n: [all.length - left.length, all.length], left, mins: null };
}

export async function readLive(env, params) {
  const has = { ra: !!(env.RA_USER && env.RA_API_KEY), steam: !!(env.STEAM_ID && env.STEAM_API_KEY) };
  const src = params.get('src'), ref = Number(params.get('ref'));
  if (src != null && (!(src === 'ra' || src === 'steam') || !Number.isInteger(ref) || ref < 1 || ref > 9999999999)) throw httpError('src must be ra or steam, with a numeric ref', 400);
  const failed = [];
  let gameFailed = false;
  const ask = (name, key, get, bad = () => failed.push(name)) => has[name] ? once(key, get).catch((e) => { bad(); console.log(`companion live: ${e.message}`); return null; }) : null;
  const [ra, steam, game] = await Promise.all([
    ask('ra', 'now:ra', () => raNow(env)),
    ask('steam', 'now:steam', () => steamNow(env)),
    src ? ask(src, `${src}:${ref}`, () => (src === 'ra' ? raGame : steamGame)(env, ref), () => { gameFailed = true; }) : null,
  ]);
  return { now: { ra, steam }, off: Object.keys(has).filter((k) => !has[k]), failed, ...(src ? { game, gameFailed } : {}) };
}
