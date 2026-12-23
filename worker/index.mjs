// Write endpoint for the tracker's admin page (../add.html). The page can't commit to
// GitHub itself: doing that needs a token, and anything the page holds is public because
// the site is a static public repo. So the token lives here as a Worker secret and the
// browser never sees it — same architecture as steph-tv-tracker's worker/index.mjs.
//
// Reads don't go through this Worker at all: games.json is already fully public on GitHub
// Pages, so the admin page just fetches it directly, the same way index.html does. This
// Worker only ever handles the three writes: add, edit, delete.
//
// Commits land on `main`, unlike steph-tv-tracker's `data` branch — that split exists there
// because marking an episode watched happens constantly and a `main` commit would trigger a
// Pages rebuild every time. Adding/editing a game happens rarely enough that a rebuild per
// edit isn't a real cost, and `main` is simpler: no branch to reconcile before it's visible.
//
// POST /games/add     body: {t, p, s, ...any other known field} -> appended with a fresh id
//                      and defaults for anything not supplied. Also immediately dispatches
//                      sync-games.yml and backfill-covers.yml (best-effort, see
//                      triggerSyncWorkflows below) instead of making the new game wait for
//                      their normal daily/weekly schedules.
// POST /games/edit     body: {id, ...fields to change} -> patches the matching game.
// POST /games/delete   body: {id} -> removes the matching game.
// POST /games/reorder  body: {ids} -> reorders the queue ("Up next") entries in place; the id
//                      set must match the current queue exactly or it 409s. No workflow
//                      dispatch, since no synced field changes.
//
// POST /owl/skip      body: {key, t, drop?} -> Kaepora Gaebora's "Not this one": snoozes that
//                      game for the owl only (7, 30, then 90 days), or flags it dropped when
//                      `drop` is true. Written to owl-skips.json, never games.json, and the
//                      response is the whole skips object. No workflow dispatch.
// POST /owl/restore   body: {key} -> deletes that game's entry: un-snoozes or un-drops it and
//                      zeroes its count. Restoring a key that isn't there is a no-op, not an
//                      error. A drop is only ever a flag, so this always undoes it.
// GET  /shelf, POST /shelf/save, /shelf/delete, /shelf/skip -> the private Shelf (what Jonny owns),
//                      kept in KV, never in the repo. Reads need Face ID too. See shelf.mjs.
// GET  /companion, /companion/live, POST /companion/note, /companion/forget -> the second-screen
//                      companion: private notes and what's being played now. See companion.mjs.
// POST /thor/decide   body: {key, t, d, url?} -> thor.html's choice on a Thor Watch project:
//                      d "tinker" (keep it on the Tinker list) or "pass" (not interested), or
//                      d null to forget the choice; {batch: [...]} applies up to 200 in one
//                      commit. Written to thor-decisions.json, which the
//                      Home Hub reads to build thor.json and leave passed projects out of its
//                      push. Never touches games.json. No workflow dispatch.
//
// Every write reads the current file fresh, applies the change, and writes back with a sha
// check, retrying on conflict — safe against racing the daily sync-games.yml/
// backfill-covers.yml bots, which commit to this same file on this same branch.
//
// GITHUB_TOKEN needs Contents:read-and-write (for the writes above) AND
// Actions:read-and-write (to dispatch those two workflows on add) — see worker/README.md.

import { corsOrigin, writeGate, handleAuth } from "./auth.mjs";
import { readShelf, saveCopy, deleteCopy, skipGame as skipShelfGame } from "./shelf.mjs";
import { readBoard, saveCard, deleteCard, linkTitle } from "./board.mjs";
import { readCompanion, saveNote, forgetNote, readLive } from "./companion.mjs";

const FILE = "games.json";
const UA = "game-tracker-admin";

// "pc" is deliberately distinct from "steam": it means a PC game that is not in the Steam
// library — Battle.net, GOG, itch, a private/offline server. The sync only looks at steam and
// steamdeck entries, so a pc game is skipped outright rather than fruitlessly searched for.
const VALID_PLATFORMS = new Set(["steam", "steamdeck", "pc", "ps5", "switch", "switch2", "ayn", "retro", "wiiu", "mobile"]);
// "ongoing" is a status, not a `casual`-style boolean modifier on "playing": every consumer in
// this codebase filters statuses by strict equality, so a new enum value excludes itself from
// all of them for free, where a flag would need remembering in each one. It marks a
// live-service/evergreen game (WoW, Marvel Snap) that is played indefinitely and never reaches
// "done" — no completion date, no HowLongToBeat estimate, by design rather than by omission.
const VALID_STATUSES = new Set(["playing", "ongoing", "queue", "soon", "done", "dropped"]);
// Mirrors the badge map in index.html's masteryBadge() — an unknown value there renders as
// nothing at all, so a typo would silently vanish from the card rather than show up wrong.
const VALID_MASTERY = new Set(["in-progress", "mastered", "platinum", "100pct"]);

const DEFAULT_GAME = {
  r: 0, h: null, cy: null, cm: null, gotm: null, gotmFlair: false, mastery: null, diff: null,
  achPct: null, achCount: null, actualHours: null, lastPlayed: null,
  casual: false, replay: false, note: null, start: null, queued: null, release: null,
};

const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": origin,
    "Vary": "Origin",
    "Cache-Control": "no-store",
  },
});

function httpError(message, status) {
  return Object.assign(new Error(message), { status });
}

async function gh(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${env.REPO}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": UA,
      ...(init.headers || {}),
    },
  });
}

// `missing` is what a file that doesn't exist yet reads as: owl-skips.json is created by its
// first write if it isn't in the repo, and the PUT then goes without a sha.
async function readJson(env, file, missing) {
  const res = await gh(env, `contents/${file}?ref=${env.BRANCH}`);
  if (res.status === 404 && missing !== undefined) return { data: missing, sha: undefined };
  if (!res.ok) throw new Error(`read ${res.status}: ${await res.text()}`);
  const meta = await res.json();
  // atob is fine here: the payload is ASCII JSON, and Workers has no Buffer.
  const decoded = decodeURIComponent(escape(atob(meta.content.replace(/\n/g, ""))));
  return { data: JSON.parse(decoded), sha: meta.sha };
}

async function writeJson(env, file, data, sha, message) {
  const body = {
    message,
    content: btoa(unescape(encodeURIComponent(JSON.stringify(data, null, 2) + "\n"))),
    branch: env.BRANCH,
    committer: { name: "game-tracker-admin", email: "actions@users.noreply.github.com" },
    ...(sha ? { sha } : {}),
  };
  return gh(env, `contents/${file}`, { method: "PUT", body: JSON.stringify(body) });
}

// Applies `mutate` (data -> data) against the latest server copy of `file`, retrying on a sha
// conflict — the same read-modify-write-retry shape as steph-tv-tracker's syncWithRetry,
// just without a merge step: there's nothing to reconcile since `mutate` always starts from
// the freshest copy on each attempt, not a possibly-stale client-held one. A `mutate` that
// returns null means "nothing to change": the current data comes back and nothing is committed.
async function mutateFile(env, file, mutate, message, { attempts = 4, missing } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    const { data, sha } = await readJson(env, file, missing);
    const next = await mutate(data);
    if (next === null) return data;
    const res = await writeJson(env, file, next, sha, message);
    if (res.ok) return next;
    last = `${res.status}: ${await res.text()}`;
    if (res.status !== 409 && res.status !== 422) throw new Error(`write ${last}`);
    await new Promise(r => setTimeout(r, 150 * (i + 1)));
  }
  throw new Error(`write failed after ${attempts} attempts — ${last}`);
}

const mutateWithRetry = (env, mutate, message, attempts = 4) => mutateFile(env, FILE, mutate, message, { attempts });

// Range/enum checks for the optional numeric and enum fields, shared by add and edit. Every
// one of these may legitimately be null ("unset"), so null/undefined always passes — this
// only rejects values that are *present but wrong*, which is the case that would otherwise
// fail silently rather than loudly: index.html renders an out-of-range diff/mastery as no
// badge at all, and a cm outside 0-11 indexes past the end of its month-name array.
export function validateGameFields(input) {
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (input.cm != null && !int(input.cm, 0, 11)) return "completion month (cm) must be an integer 0-11";
  if (input.cy != null && !int(input.cy, 1970, 2100)) return "completion year (cy) must be an integer 1970-2100";
  if (input.y != null && !int(input.y, 1970, 2100)) return "release year (y) must be an integer 1970-2100";
  if (input.diff != null && !int(input.diff, 1, 5)) return "difficulty (diff) must be an integer 1-5";
  if (input.r != null && !(typeof input.r === "number" && input.r >= 0 && input.r <= 10)) {
    return "rating (r) must be a number 0-10";
  }
  if (input.replay != null && ![false, true, "replay", "100pct", "1.0"].includes(input.replay)) return "replay must be one of replay, 100pct, 1.0 (or false)";
  if (input.priorH != null && !(typeof input.priorH === "number" && input.priorH >= 0)) return "priorH must be a number of hours, 0 or more";
  if (input.mastery != null && !VALID_MASTERY.has(input.mastery)) {
    return `mastery must be one of: ${[...VALID_MASTERY].join(", ")}`;
  }
  // "Mon YYYY" is what index.html's badge renders verbatim and what the club list is keyed by,
  // so a typo ("July 2026", "Jul 26") would silently fail to match any pick rather than erroring.
  if (input.gotm != null && !/^[A-Z][a-z]{2} \d{4}$/.test(input.gotm)) {
    return 'gotm must look like "Jul 2026"';
  }
  // Release date for an unreleased game, so index.html can count down to it instead of the
  // date living inside a free-text note. Same YYYY-MM-DD shape as start/queued, and it has to
  // be a real calendar date: "2026-02-30" would render as March 2 without complaint.
  if (input.release != null) {
    const m = typeof input.release === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.release);
    const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!d || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
      return 'release must be a real date like "2026-11-04"';
    }
  }
  if (input.gotmFlair != null && typeof input.gotmFlair !== "boolean") {
    return "gotmFlair must be a boolean";
  }
  return null;
}

export function validateNewGame(input) {
  if (!input || typeof input !== "object") return "body must be an object";
  if (!input.t || typeof input.t !== "string" || !input.t.trim()) return "title (t) is required";
  if (!VALID_PLATFORMS.has(input.p)) return `platform (p) must be one of: ${[...VALID_PLATFORMS].join(", ")}`;
  if (!VALID_STATUSES.has(input.s)) return `status (s) must be one of: ${[...VALID_STATUSES].join(", ")}`;
  return validateGameFields(input);
}

// Reserve before committing. A failed add can leave a gap, but can never recycle an id.
async function gameId(env, floor, reserve) {
  const res = await env.WRITES.getByName("game-id").fetch("https://internal/game-id", {
    method: "POST", body: JSON.stringify({ floor, reserve }),
  });
  if (!res.ok) throw new Error("could not update the next game id");
  return res.json();
}

export async function addGame(env, input) {
  const err = validateNewGame(input);
  if (err) throw httpError(err, 400);
  let id;
  return mutateWithRetry(env, async (games) => {
    const floor = Math.max(0, ...games.map(g => g.id)) + 1;
    if (!id || id < floor) id = await gameId(env, floor, true);
    const game = { ...DEFAULT_GAME, ...input, t: input.t.trim(), id };
    return [...games, game];
  }, `Add game: ${input.t.trim()}`);
}

// Resolves to { games, changed }. An edit that matches what's already there (the same save
// sent twice, e.g. a retry while Pages was still publishing the first) writes nothing: the
// contents API would otherwise commit an identical file as an empty "Edit game #n".
export async function editGame(env, id, patch) {
  if (typeof id !== "number") throw httpError("id must be a number", 400);
  if (patch.p !== undefined && !VALID_PLATFORMS.has(patch.p)) throw httpError("invalid platform", 400);
  if (patch.s !== undefined && !VALID_STATUSES.has(patch.s)) throw httpError("invalid status", 400);
  const fieldErr = validateGameFields(patch);
  if (fieldErr) throw httpError(fieldErr, 400);
  let changed = false;
  const games = await mutateWithRetry(env, (games) => {
    const idx = games.findIndex(g => g.id === id);
    if (idx === -1) throw httpError(`no game with id ${id}`, 404);
    const merged = { ...games[idx], ...patch };
    changed = JSON.stringify(merged) !== JSON.stringify(games[idx]);
    if (!changed) return null;
    const next = [...games];
    next[idx] = merged;
    return next;
  }, `Edit game #${id}`);
  return { games, changed };
}

// Up Next's 1..N numbering on the page is just games.json array order, so reordering that
// array *is* the reorder — no new priority field, which is why this is possible at all
// (index.html's drag code deferred in-section reordering on the grounds that it "would need
// a new order/priority field this schema doesn't have"). The sync scripts all look games up
// by id, so array position is invisible to them.
//
// Only the queue entries move: their existing array indices are collected and refilled in the
// submitted order, leaving every other game exactly where it was. That keeps the commit diff
// to the queue rows instead of rewriting the file's whole ordering.
//
// The submitted id set must match the current queue set exactly. A stale client — one that
// loaded before a game was added to the queue, or before a drag moved one out of it — would
// otherwise silently drop or resurrect entries; 409 tells the page to reload instead.
export async function reorderQueue(env, ids) {
  if (!Array.isArray(ids) || !ids.every(n => typeof n === "number")) {
    throw httpError("ids must be an array of numbers", 400);
  }
  if (new Set(ids).size !== ids.length) throw httpError("ids must not contain duplicates", 400);
  return mutateWithRetry(env, (games) => {
    const positions = [];
    games.forEach((g, i) => { if (g.s === "queue") positions.push(i); });
    const current = positions.map(i => games[i].id);
    const same = current.length === ids.length && current.every(id => ids.includes(id));
    if (!same) {
      throw httpError(
        `up-next has changed since this list was loaded (server has ${current.length} queued, request had ${ids.length}) — reload and try again`,
        409,
      );
    }
    const byId = new Map(games.map(g => [g.id, g]));
    const next = [...games];
    positions.forEach((pos, n) => { next[pos] = byId.get(ids[n]); });
    return next;
  }, `Reorder up next (${ids.length} games)`);
}

export async function deleteGame(env, id) {
  if (typeof id !== "number") throw httpError("id must be a number", 400);
  return mutateWithRetry(env, async (games) => {
    const idx = games.findIndex(g => g.id === id);
    if (idx === -1) throw httpError(`no game with id ${id}`, 404);
    // Also cover games that predate the counter, even if the last game is deleted.
    await gameId(env, id + 1, false);
    return games.filter(g => g.id !== id);
  }, `Delete game #${id}`);
}

// ─── Kaepora Gaebora's skips ───────────────────────────
// "Not this one" on owl.html. The same shape and rules as pick.js's nextSkip/isHidden (its
// tests compare SNOOZE_DAYS), kept here because the Worker can't load a browser script. Lives in
// its own file so a turn-down never touches games.json: a snoozed or dropped game is only hidden
// from the owl, and Restore is deleting the entry.
const SKIPS_FILE = "owl-skips.json";
export const SNOOZE_DAYS = [7, 30, 90];
// id:<n> tracked, steam:<appid>, ra:<normTitle> (RA runs and club picks), canon:<normTitle>.
const SKIP_KEY = /^(id:\d{1,9}|steam:\d{1,9}|(ra|canon):[a-z0-9][a-z0-9 ]{0,120})$/;

const ymdUTC = (d) => d.toISOString().slice(0, 10);

export function nextSkip(entry, title, { drop = false, now = new Date() } = {}) {
  const count = ((entry && entry.count) || 0) + 1;
  const last = ymdUTC(now);
  if (drop) return { t: title, count, until: null, dropped: true, last };
  const days = SNOOZE_DAYS[Math.min(count, SNOOZE_DAYS.length) - 1];
  return { t: title, count, until: ymdUTC(new Date(now.getTime() + days * 86400000)), dropped: false, last };
}

export async function skipGame(env, { key, t, drop }, now = new Date()) {
  if (typeof key !== "string" || !SKIP_KEY.test(key)) throw httpError("key must look like id:12, steam:730, ra:title or canon:title", 400);
  if (typeof t !== "string" || !t.trim() || t.length > 200) throw httpError("title (t) is required", 400);
  if (drop !== undefined && typeof drop !== "boolean") throw httpError("drop must be a boolean", 400);
  return mutateFile(env, SKIPS_FILE, (skips) => ({
    ...skips,
    [key]: nextSkip(skips[key], t.trim(), { drop: !!drop, now }),
  }), `Owl: ${drop ? "drop" : "snooze"} ${t.trim()}`, { missing: {} });
}

export async function restoreGame(env, { key }) {
  if (typeof key !== "string" || !SKIP_KEY.test(key)) throw httpError("key must look like id:12, steam:730, ra:title or canon:title", 400);
  return mutateFile(env, SKIPS_FILE, (skips) => {
    if (!(key in skips)) return null;
    const { [key]: gone, ...rest } = skips;
    return rest;
  }, `Owl: restore ${key}`, { missing: {} });
}

// ─── Thor Watch decisions (thor.html) ───────────────────
// One entry per project, keyed like the hub's mute_key (home-hub thor_publish.py): "ra:" plus the
// project's name in lowercase words. The hub decides everything else (what's new, which link).
const THOR_FILE = "thor-decisions.json";
const THOR_KEY = /^ra:[a-z0-9][a-z0-9 ]{0,120}$/;
const THOR_CHOICES = new Set(["tinker", "pass"]);

function checkDecision({ key, t, d, url }) {
  if (typeof key !== "string" || !THOR_KEY.test(key)) throw httpError("key must look like ra:project name", 400);
  if (d !== null && !THOR_CHOICES.has(d)) throw httpError('d must be "tinker", "pass" or null', 400);
  if (d !== null && (typeof t !== "string" || !t.trim() || t.length > 200)) throw httpError("title (t) is required", 400);
  if (url != null && (typeof url !== "string" || !/^https:\/\//.test(url) || url.length > 500)) throw httpError("url must be https", 400);
}

// body is one decision {key, t, d, url?}, or {batch: [decision, ...]} (up to 200) applied in one
// commit, which is how thor.html's "Not interested in the rest" clears an inbox in a single tap.
export async function decideThor(env, body, now = new Date()) {
  const list = Array.isArray(body && body.batch) ? body.batch : [body || {}];
  if (!list.length || list.length > 200) throw httpError("batch must hold 1 to 200 decisions", 400);
  list.forEach(checkDecision);
  return mutateFile(env, THOR_FILE, (all) => {
    let next = { ...all }, changed = false;
    for (const { key, t, d, url } of list) {
      if (d === null) {
        if (key in next) { delete next[key]; changed = true; }
      } else {
        next[key] = { t: t.trim(), d, at: ymdUTC(now), ...(url ? { url } : {}) };
        changed = true;
      }
    }
    return changed ? next : null;
  }, list.length > 1 ? `Thor: ${list.length} decisions` : `Thor: ${list[0].d || "forget"} ${list[0].d ? list[0].t.trim() : list[0].key}`,
  { missing: {} });
}

// Fires the daily Steam/RA sync and the SteamGridDB cover backfill immediately after a new
// game is added, instead of making it wait for their normal daily/weekly schedules. Reuses
// gh() as-is — the Actions dispatch endpoint needs the exact same repo base URL and auth
// header the Contents API calls already use. Both workflows have workflow_dispatch:{} with
// no required inputs, so the body only needs a ref.
//
// Best-effort and never throws: the game is already committed by the time this runs, so a
// dispatch failure (e.g. the token lacks Actions:write, or GitHub hiccups) must never fail
// or roll back the add itself — it only means the new game waits for the normal schedule
// instead of syncing immediately.
async function triggerWorkflow(env, workflowFile) {
  try {
    const res = await gh(env, `actions/workflows/${workflowFile}/dispatches`, {
      method: "POST",
      body: JSON.stringify({ ref: env.BRANCH }),
    });
    if (!res.ok) return { workflow: workflowFile, ok: false, error: `${res.status}: ${await res.text()}` };
    return { workflow: workflowFile, ok: true };
  } catch (e) {
    return { workflow: workflowFile, ok: false, error: String(e.message || e) };
  }
}

export async function triggerSyncWorkflows(env) {
  return Promise.all([
    triggerWorkflow(env, "sync-games.yml"),
    triggerWorkflow(env, "backfill-covers.yml"),
  ]);
}

const changes = {
  "/shelf/save": saveCopy, "/shelf/delete": deleteCopy, "/shelf/skip": skipShelfGame,
  "/board/save": saveCard, "/board/delete": deleteCard,
  "/companion/note": saveNote, "/companion/forget": forgetNote,
};
const readers = { shelf: readShelf, board: readBoard, companion: readCompanion };

// KV has no conditional put. One Durable Object per key keeps the check and the write
// together across Worker instances, including while awaiting the history and live puts.
export class TrackerWrites {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  fetch(request) {
    return this.state.blockConcurrencyWhile(async () => {
      try {
        const path = new URL(request.url).pathname;
        const body = await request.json();
        const storage = this.state.storage;
        if (path === "/game-id") {
          const next = Math.max(await storage.get("nextId") || 1, body.floor);
          await storage.put("nextId", next + (body.reserve ? 1 : 0));
          return Response.json(next);
        }

        const read = readers[path.split("/")[1]];
        let current = await read(this.env);
        const last = await storage.get("last");
        // KV reads can lag a successful put. Use the acknowledged copy during propagation,
        // or fail closed if the object restarted and lost its in-memory copy.
        if (last && (!current.updatedAt || current.updatedAt < last.updatedAt)) {
          if (this.latest?.updatedAt !== last.updatedAt) throw httpError("still syncing, try again shortly", 503);
          current = this.latest;
        }
        // Cached clients can omit base or send null. Their writes still run in order.
        if (body?.base != null && body.base !== current.updatedAt) return Response.json(current, { status: 409 });
        // KV permits one write per second to the same key.
        const wait = last && last.writtenAt + 1000 - Date.now();
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        const now = new Date(Math.max(Date.now(), (Date.parse(current.updatedAt) || 0) + 1));
        const next = await changes[path](this.env, body, current, now);
        if (next.updatedAt !== current.updatedAt) {
          this.latest = next;
          await storage.put("last", { updatedAt: next.updatedAt, writtenAt: Date.now() });
        }
        return Response.json(next);
      } catch (e) {
        return Response.json({ error: String(e.message || e) }, { status: e.status || 502 });
      }
    });
  }
}

export default {
  async fetch(request, env) {
    const reqOrigin = request.headers.get("Origin");
    const cors = corsOrigin(env, reqOrigin);
    const origin = cors.header;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Sync-Key, X-Session",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin",
        },
      });
    }

    // Only the sites may call this from a browser. Not a security boundary (a non-browser
    // client can send any Origin it likes), but it stops other pages using the endpoint. The
    // boundary for writes is the Face ID session checked by writeGate below.
    if (!cors.ok) return json({ error: "origin not allowed" }, 403, origin);

    const url = new URL(request.url);
    const authRes = await handleAuth(request, env, url, json, origin);
    if (authRes) return authRes;

    // The page is public, so this key is public too: it deters drive-by writes, it does not
    // authenticate anyone. The real safety net is that every write is a git commit — anything
    // unwanted is recoverable with git revert.
    if (env.SYNC_KEY && request.headers.get("X-Sync-Key") !== env.SYNC_KEY) {
      return json({ error: "bad key" }, 401, origin);
    }

    // The Shelf is private, so unlike games.json even reading it needs a Face ID session.
    if (request.method === "GET" && url.pathname.replace(/\/+$/, "").endsWith("/shelf")) {
      const locked = await writeGate(request, env, json, origin);
      if (locked) return locked;
      try { return json(await readShelf(env), 200, origin); }
      catch (e) { return json({ error: String(e.message || e) }, e.status || 502, origin); }
    }

    // The board (board.mjs) is private for the same reason.
    if (request.method === "GET" && url.pathname.replace(/\/+$/, "").endsWith("/board")) {
      const locked = await writeGate(request, env, json, origin);
      if (locked) return locked;
      try { return json(await readBoard(env), 200, origin); }
      catch (e) { return json({ error: String(e.message || e) }, e.status || 502, origin); }
    }

    // So is the companion (companion.mjs): private notes, and what's being played this minute.
    const companion = request.method === "GET" && url.pathname.match(/\/companion(\/live)?\/*$/);
    if (companion) {
      const locked = await writeGate(request, env, json, origin);
      if (locked) return locked;
      try { return json(companion[1] ? await readLive(env, url.searchParams) : await readCompanion(env), 200, origin); }
      catch (e) { return json({ error: String(e.message || e) }, e.status || 502, origin); }
    }

    if (request.method !== "POST") return json({ error: "method not allowed" }, 405, origin);

    // Every route below writes, so every one needs a Face ID session (when REQUIRE_AUTH is on).
    const locked = await writeGate(request, env, json, origin);
    if (locked) return locked;

    try {
      let body;
      try { body = await request.json(); }
      catch { return json({ error: "body must be JSON" }, 400, origin); }

      if (url.pathname.endsWith("/games/add")) {
        const games = await addGame(env, body);
        const triggers = await triggerSyncWorkflows(env);
        return json({ games, triggers }, 200, origin);
      }
      if (url.pathname.endsWith("/games/edit")) {
        const { id, ...patch } = body;
        const { games, changed } = await editGame(env, id, patch);
        // Only a status change affects what the hub push and Steam/RA sync care about
        // (now_playing/up_next categorization, whether a game is even synced at all) —
        // an edit to a note or rating would just burn an Actions run for an identical
        // sync result, same reasoning /games/reorder already documents.
        if ("s" in patch && changed) {
          const triggers = await triggerSyncWorkflows(env);
          return json({ games, triggers }, 200, origin);
        }
        return json(games, 200, origin);
      }
      if (url.pathname.endsWith("/games/delete")) {
        const games = await deleteGame(env, body.id);
        return json(games, 200, origin);
      }
      // No triggerSyncWorkflows here, unlike /games/add: reordering changes no field that
      // Steam/RA sync or the cover backfill reads, so dispatching them would burn two
      // Actions runs to produce an identical file.
      if (url.pathname.endsWith("/games/reorder")) {
        const games = await reorderQueue(env, body.ids);
        return json(games, 200, origin);
      }
      // Neither owl endpoint dispatches a workflow: owl-skips.json is read by nothing but the
      // page and the weekend pick, so there is no sync to refresh.
      if (url.pathname.endsWith("/owl/skip")) return json(await skipGame(env, body), 200, origin);
      if (url.pathname.endsWith("/owl/restore")) return json(await restoreGame(env, body), 200, origin);
      const change = Object.keys(changes).find(path => url.pathname.endsWith(path));
      if (change) {
        const writer = env.WRITES.getByName(change.split("/")[1]);
        const res = await writer.fetch("https://internal" + change, { method: "POST", body: JSON.stringify(body) });
        return json(await res.json(), res.status, origin);
      }
      if (url.pathname.endsWith("/thor/decide")) return json(await decideThor(env, body), 200, origin);
      if (url.pathname.endsWith("/board/title")) return json(await linkTitle(body), 200, origin);
      return json({ error: "not found" }, 404, origin);
    } catch (e) {
      // Never 200 on a failed write: the page must show the error, not assume it saved.
      return json({ error: String(e.message || e) }, e.status || 502, origin);
    }
  },
};
