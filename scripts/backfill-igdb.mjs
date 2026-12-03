#!/usr/bin/env node
// Game details from IGDB (the catalog VideoGameTrackarr uses too). For every game in games.json it
// finds the IGDB entry and keeps what the pages show in igdb.json (bot file, keyed by tracker id):
// genres, series, release date, platforms, summary, cover id, rating and IGDB's time-to-beat. It
// also fills a BLANK `g` (genre), `y` (release year) and, after HowLongToBeat has had its turn, a
// blank `h` in games.json. Like backfill-hltb.mjs it never overwrites a value a person typed.
//
// The IGDB id is also the key the library sync (VideoGameTrackarr) will join on, so a wrong match
// costs more than a blank. Matching therefore follows the HLTB and cover rules: exact normalized
// title only (with the same Steam/Zelda aliases), editions and DLC dropped; several left are
// narrowed by platform, then by the record's release year, then to the main game; still more than
// one means no match, listed on the run summary. A person settles those with the optional `igdb`
// key in games.json: an IGDB id pins the match, `false` says "not on IGDB, stop asking".
//
// Credentials: IGDB uses a Twitch app (IGDB_CLIENT_ID / IGDB_CLIENT_SECRET repo secrets). Without
// them the step says so and does nothing. A matched game is not looked up again unless its pin
// changes; an unmatched one is retried after RETRY_DAYS. Requests stay under IGDB's 4 per second.

import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { normalize } from "./backfill-covers.mjs";
import { hltbCandidates, formatHours } from "./backfill-hltb.mjs";

const API = "https://api.igdb.com/v4";
export const RETRY_DAYS = 7;
// Bump when the matching rules change: every unmatched game is then tried again on the next run.
export const MATCHER_V = 2;
const GAME_FIELDS = "name,slug,url,first_release_date,genres.name,themes.name,franchises.name,collections.name,platforms.name,summary,cover.image_id,total_rating,game_type.type,version_parent";
// IGDB game types that are a game in their own right. DLC, bundles, mods, episodes, seasons and
// updates are not what a tracker row means.
const OK_TYPES = new Set(["Main Game", "Remake", "Remaster", "Port", "Expanded Game", "Standalone Expansion", "Expansion"]);
// IGDB platform names per tracker platform. Only a tie-breaker: a Steam game also out on Switch
// still matches. ayn/retro are emulated, so they don't narrow anything.
export const PLATFORM_NAMES = {
  steam: ["PC (Microsoft Windows)"], steamdeck: ["PC (Microsoft Windows)"], pc: ["PC (Microsoft Windows)"],
  ps5: ["PlayStation 5"], switch: ["Nintendo Switch"], switch2: ["Nintendo Switch 2"], wiiu: ["Wii U"], mobile: ["iOS", "Android"],
};
// IGDB's genre names are long; the tracker's `g` is short free text.
const GENRE_SHORT = {
  "Role-playing (RPG)": "RPG", "Hack and slash/Beat 'em up": "Hack and slash", "Real Time Strategy (RTS)": "RTS",
  "Turn-based strategy (TBS)": "Strategy", "Point-and-click": "Point and click", "Card & Board Game": "Card game",
  "Quiz/Trivia": "Trivia", "Shooter": "Shooter", "Platform": "Platformer",
};
const FILL_H = new Set(["playing", "queue", "soon", "done"]);

export function shortGenre(name) { return GENRE_SHORT[name] || name; }
// IGDB lists genres in its own order, so the first can be a weak label ("Music" for Deltarune,
// "Indie" for half of Steam). Prefer a real genre when there is one.
const WEAK_GENRES = new Set(["Music", "Indie", "Arcade", "Pinball"]);
export function bestGenre(genres) { return genres.find(g => !WEAK_GENRES.has(g)) || genres[0]; }
// Spacing differences don't make a different game: "Nier: Automata" is IGDB's "NieR:Automata".
const tight = s => normalize(s).replace(/\s+/g, "");

// The one IGDB result that is this game, or why none is.
export function pickMatch(results, game) {
  const names = new Set(hltbCandidates(game.t).map(tight));
  let pool = results.filter(r => names.has(tight(String(r.name || ""))) && !r.version_parent
    && (!r.game_type || OK_TYPES.has(r.game_type.type)));
  if (!pool.length) return { match: null, reason: "no exact title match", candidates: results.slice(0, 5).map(label) };
  const narrow = f => { const n = pool.filter(f); if (n.length) pool = n; };
  const plats = PLATFORM_NAMES[game.p];
  if (pool.length > 1 && plats) narrow(r => (r.platforms || []).some(p => plats.includes(p.name)));
  if (pool.length > 1 && game.y) narrow(r => yearOf(r) === Number(game.y));
  if (pool.length > 1) narrow(r => r.game_type && r.game_type.type === "Main Game");
  if (pool.length > 1) return { match: null, reason: `${pool.length} IGDB games share this title; add a year, or pin one with "igdb": <id>`, candidates: pool.map(label) };
  return { match: pool[0], reason: null };
}

function yearOf(r) { return r.first_release_date ? new Date(r.first_release_date * 1000).getUTCFullYear() : null; }
function label(r) { return `${r.name} (${yearOf(r) ?? "?"}, id ${r.id})`; }
const hours = s => (typeof s === "number" && s > 0 ? Math.round(s / 360) / 10 : null);

// What igdb.json keeps for a match.
export function detailsOf(r, ttb, pinned = false) {
  const rel = r.first_release_date ? new Date(r.first_release_date * 1000).toISOString().slice(0, 10) : null;
  return {
    id: r.id, name: r.name, url: r.url || (r.slug ? `https://www.igdb.com/games/${r.slug}` : null),
    released: rel, year: yearOf(r),
    genres: (r.genres || []).map(g => g.name), themes: (r.themes || []).map(t => t.name),
    series: (r.collections || [])[0]?.name || (r.franchises || [])[0]?.name || null,
    platforms: (r.platforms || []).map(p => p.name),
    summary: r.summary || null, cover: r.cover?.image_id || null,
    rating: typeof r.total_rating === "number" ? Math.round(r.total_rating) : null,
    ttb: ttb ? { hastily: hours(ttb.hastily), normally: hours(ttb.normally), completely: hours(ttb.completely) } : null,
    pinned,
  };
}

// Fills blanks in one games.json record from its details. Returns the field names it filled.
export function fillBlanks(game, d) {
  const filled = [];
  const blank = v => v === null || v === undefined || v === "";
  if (blank(game.g) && d.genres.length) { game.g = shortGenre(bestGenre(d.genres)); filled.push("g"); }
  if (blank(game.y) && d.year) { game.y = d.year; filled.push("y"); }
  if (blank(game.h) && FILL_H.has(game.s) && d.ttb?.normally) { game.h = formatHours(d.ttb.normally * 3600); filled.push("h"); }
  return filled;
}

// Which games need a lookup this run.
export function needsLookup(game, prev, now = new Date()) {
  if (game.igdb === false) return false;
  const known = prev.games?.[game.id];
  if (typeof game.igdb === "number") return !known || known.id !== game.igdb;
  if (known) return false;
  const miss = prev.unmatched?.[game.id];
  if (!miss || miss.title !== game.t || miss.v !== MATCHER_V) return true;
  return (now - new Date(miss.triedAt)) / 86400000 >= RETRY_DAYS;
}

export class Igdb {
  constructor(clientId, clientSecret, fetchImpl = fetch, pauseMs = 300) {
    Object.assign(this, { clientId, clientSecret, fetchImpl, pauseMs, token: null });
  }
  async auth() {
    const u = `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(this.clientId)}&client_secret=${encodeURIComponent(this.clientSecret)}&grant_type=client_credentials`;
    const res = await this.fetchImpl(u, { method: "POST" });
    if (!res.ok) throw new Error(`Twitch token -> ${res.status}`);
    this.token = (await res.json()).access_token;
  }
  async query(endpoint, body) {
    if (!this.token) await this.auth();
    if (this.pauseMs) await new Promise(r => setTimeout(r, this.pauseMs));
    const res = await this.fetchImpl(`${API}/${endpoint}`, {
      method: "POST", body,
      headers: { "Client-ID": this.clientId, Authorization: `Bearer ${this.token}`, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`IGDB ${endpoint} -> ${res.status}`);
    return res.json();
  }
  async search(title) {
    return this.query("games", `search "${title.replace(/"/g, '\\"')}"; fields ${GAME_FIELDS}; limit 25;`);
  }
  async byId(id) {
    return (await this.query("games", `fields ${GAME_FIELDS}; where id = ${Number(id)};`))[0] || null;
  }
  async timeToBeat(ids) {
    if (!ids.length) return new Map();
    const rows = await this.query("game_time_to_beats", `fields game_id,hastily,normally,completely; where game_id = (${ids.join(",")}); limit 500;`);
    return new Map(rows.map(r => [r.game_id, r]));
  }
}

// One run over the library. Mutates `games` (blank fills only) and returns the new igdb.json.
export async function run(games, prev, igdb, now = new Date(), log = console.log) {
  const out = { updatedAt: now.toISOString(), games: { ...(prev.games || {}) }, unmatched: { ...(prev.unmatched || {}) } };
  const ids = new Set(games.map(g => String(g.id)));
  for (const k of Object.keys(out.games)) if (!ids.has(k)) delete out.games[k];
  for (const k of Object.keys(out.unmatched)) if (!ids.has(k)) delete out.unmatched[k];
  const found = [];
  for (const g of games) {
    if (g.igdb === false) { delete out.games[g.id]; delete out.unmatched[g.id]; continue; }
    if (!needsLookup(g, prev, now)) continue;
    let match = null, why = null, candidates = [];
    if (typeof g.igdb === "number") {
      match = await igdb.byId(g.igdb);
      if (!match) why = `pinned id ${g.igdb} not found on IGDB`;
    } else {
      let results = [];
      for (const q of hltbCandidates(g.t)) { results = results.concat(await igdb.search(q)); }
      const seen = new Set(); results = results.filter(r => !seen.has(r.id) && seen.add(r.id));
      ({ match, reason: why, candidates = [] } = pickMatch(results, g));
    }
    if (match) { found.push([g, match]); delete out.unmatched[g.id]; }
    else { delete out.games[g.id]; out.unmatched[g.id] = { title: g.t, reason: why, candidates, triedAt: now.toISOString(), v: MATCHER_V }; }
  }
  const ttb = await igdb.timeToBeat(found.map(([, m]) => m.id));
  for (const [g, m] of found) out.games[g.id] = detailsOf(m, ttb.get(m.id), typeof g.igdb === "number");
  const fills = [];
  for (const g of games) {
    const d = out.games[g.id];
    if (!d) continue;
    const f = fillBlanks(g, d);
    if (f.length) fills.push(`${g.t}: ${f.join(", ")}`);
  }
  log(`IGDB: ${found.length} matched this run, ${Object.keys(out.games).length} known, ${Object.keys(out.unmatched).length} unmatched, ${fills.length} records filled.`);
  return { out, fills };
}

export function summary(out, fills, games) {
  const byId = new Map(games.map(g => [String(g.id), g]));
  const rows = Object.entries(out.unmatched).map(([id, u]) => `| ${byId.get(id)?.t ?? u.title} | ${id} | ${u.reason} | ${(u.candidates || []).join("; ")} |`);
  return `### IGDB game details\n\n${Object.keys(out.games).length} games matched, ${rows.length} not.\n\n`
    + (fills.length ? `Filled blanks: ${fills.join(" · ")}\n\n` : "")
    + (rows.length ? `| Game | id | Why | IGDB candidates |\n|---|---|---|---|\n${rows.join("\n")}\n\nPin one with \`"igdb": <id>\` in games.json, or \`"igdb": false\` if it isn't on IGDB.\n` : "");
}

async function main() {
  const { IGDB_CLIENT_ID: id, IGDB_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) { console.log("IGDB: no IGDB_CLIENT_ID / IGDB_CLIENT_SECRET secrets yet, skipped."); return; }
  const games = JSON.parse(await fs.readFile("games.json", "utf8"));
  let prev = {};
  try { prev = JSON.parse(await fs.readFile("igdb.json", "utf8")); } catch {}
  const { out, fills } = await run(games, prev, new Igdb(id, secret));
  await fs.writeFile("igdb.json", JSON.stringify(out, null, 1) + "\n");
  if (fills.length) await fs.writeFile("games.json", JSON.stringify(games, null, 2) + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary(out, fills, games));
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch(e => { console.error(`IGDB lookup failed: ${e.message}`); process.exit(1); });
}
