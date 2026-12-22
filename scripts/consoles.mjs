// Console hours and PlayStation trophies for the tracker (Jonny, 2026-12-03: "can it also do ps5?").
//
// PS5 / PS4: PlayStation's own gamelist API keeps lifetime play time per title, the same numbers
// the console's profile shows. sync-apis.mjs signs in with PSN_NPSSO (a sign-in cookie Jonny saves
// as a GitHub secret, good for about two months), reads the list, and sets actualHours and
// lastPlayed on matching ps5/ps4 games, the way Steam's playtime does. The daily ledger then
// snapshots them, so the year in review sees PS5 binges and streaks from that day on.
// The same sign-in reads trophy counts (including DLC) and promotes earned platinums.
// Only lists with more earned trophies than logged unlocks need their details fetched.
//
// Switch / Switch 2: Nintendo has no such list. Home Assistant's Nintendo parental controls
// integration reports today's minutes per game per player; a Home Assistant template sensor
// saves that every night at 23:55 (14 days kept), and a Beast timer copies new days into
// switch-play.json here (~/switch-play/pull.sh). This file turns that log into `trackedH`, the
// hours seen since logging began: NOT lifetime, so it never replaces a finished game's hours,
// but the ledger records it (from a zero baseline) so each day's play counts.
//
// Matching is by title, normalized like the Steam sync, with SWITCH/PSN alias maps for the odd one out.

import { psnUnlockRows } from "./ledger.mjs";

export function normalize(title) {
  return String(title || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[:'".!™®]/g, "").replace(/\s+/g, " ").trim();
}
const r1 = (x) => Math.round(x * 10) / 10;

// ─── PlayStation ────────────────────────────────────────
// The PlayStation app's public OAuth client, the same one psnawp and every PSN tool uses.
const PSN_AUTH = "https://ca.account.sony.com/api/authz/v3/oauth";
const PSN_CLIENT = "09515159-7237-4370-9b40-3806e67c0891";
const PSN_BASIC = "MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=";
const PSN_REDIRECT = "com.scee.psxandroid.scecompcall://redirect";
export const PSN_PLATFORMS = new Set(["ps5", "ps4"]);
export const PSN_NAME_ALIASES = {};

// "PT12H3M7S" (and "P1DT2H") -> hours.
export function psnDurationHours(d) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(d || ""));
  if (!m) return 0;
  const [, D, H, M, S] = m.map((x) => Number(x || 0));
  return D * 24 + H + M / 60 + S / 3600;
}

export async function psnAccessToken(npsso) {
  const q = new URLSearchParams({ access_type: "offline", client_id: PSN_CLIENT, redirect_uri: PSN_REDIRECT,
    response_type: "code", scope: "psn:mobile.v2.core psn:clientapp" });
  const a = await fetch(`${PSN_AUTH}/authorize?${q}`, { headers: { Cookie: `npsso=${npsso}` }, redirect: "manual" });
  const loc = a.headers.get("location") || "";
  const code = new URL(loc, "https://x.invalid").searchParams.get("code");
  if (!code) throw new Error("sign-in refused (PSN_NPSSO has probably expired; save a fresh one)");
  const t = await fetch(`${PSN_AUTH}/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${PSN_BASIC}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, redirect_uri: PSN_REDIRECT, grant_type: "authorization_code", token_format: "jwt" }),
  });
  if (!t.ok) throw new Error(`token exchange failed (${t.status})`);
  const j = await t.json();
  if (!j.access_token) throw new Error("token exchange gave no access token");
  return j.access_token;
}

export async function psnTitles(token) {
  const out = [];
  for (let offset = 0, guard = 0; offset != null && guard < 20; guard++) {
    const r = await fetch(`https://m.np.playstation.com/api/gamelist/v2/users/me/titles?categories=ps4_game,ps5_native_game&limit=200&offset=${offset}`,
      { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`game list failed (${r.status})`);
    const j = await r.json();
    out.push(...(j.titles || []));
    offset = j.nextOffset != null && j.nextOffset > offset ? j.nextOffset : null;
  }
  return out;
}

// Applies PSN titles to tracked ps5/ps4 games. Returns the number changed. A title played on
// both PS4 and PS5 shows up twice; their hours add up.
export function applyPsnTitles(games, titles, log = []) {
  const hrs = new Map(), last = new Map();
  for (const t of titles) {
    const k = normalize(t.name || t.localizedName);
    hrs.set(k, (hrs.get(k) || 0) + psnDurationHours(t.playDuration));
    const lp = (t.lastPlayedDateTime || "").slice(0, 10);
    if (lp && (!last.get(k) || lp > last.get(k))) last.set(k, lp);
  }
  let changed = 0;
  for (const g of games) {
    if (!PSN_PLATFORMS.has(g.p)) continue;
    const k = normalize(PSN_NAME_ALIASES[g.t] || g.t);
    if (!hrs.has(k)) { log.push(`PSN: no play history for "${g.t}"`); continue; }
    const h = r1(hrs.get(k)) || null, lp = last.get(k) || null;
    if (h && g.actualHours !== h) { g.actualHours = h; changed++; }
    if (lp && g.lastPlayed !== lp && (!g.lastPlayed || lp > g.lastPlayed)) { g.lastPlayed = lp; changed++; }
  }
  return changed;
}

export async function syncPsn(games, log, warnings, npsso = process.env.PSN_NPSSO) {
  if (!npsso) { log.push("PSN: no PSN_NPSSO set, PS5 hours skipped"); return { ok: false }; }
  try {
    const token = await psnAccessToken(npsso);
    const titles = await psnTitles(token);
    const n = applyPsnTitles(games, titles, log);
    log.push(`PSN: ${titles.length} titles read, ${n} updates`);
    return { ok: true, titles, token };
  } catch (e) {
    log.push(`PSN failed: ${e.message}`);
    warnings.push(`PS5 hours not updated: ${e.message}`);
    return { ok: false };
  }
}

async function psnTrophyGet(token, path) {
  const r = await fetch(`https://m.np.playstation.com/api/trophy/v1/${path}`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw Object.assign(new Error(`trophy request failed (${r.status})`), { status: r.status });
  return r.json();
}

export async function psnTrophyTitles(token) {
  const out = [];
  for (let offset = 0, guard = 0; offset != null && guard < 20; guard++) {
    const j = await psnTrophyGet(token, `users/me/trophyTitles?limit=800&offset=${offset}`);
    out.push(...j.trophyTitles);
    offset = j.nextOffset != null && j.nextOffset > offset ? j.nextOffset : null;
  }
  return out;
}

export async function psnTrophyDetails(token, title) {
  const path = `npCommunicationIds/${title.npCommunicationId}/trophyGroups/all/trophies?npServiceName=${title.npServiceName}`;
  const defs = await psnTrophyGet(token, path);
  const mine = await psnTrophyGet(token, `users/me/${path}`);
  return { defs: defs.trophies, mine: mine.trophies };
}

const trophyCount = counts => ["bronze", "silver", "gold", "platinum"].reduce((n, k) => n + (Number(counts?.[k]) || 0), 0);

export function applyPsnTrophies(games, trophyTitles, log = []) {
  const byName = new Map(), matched = [];
  for (const title of trophyTitles) {
    const k = normalize(title.trophyTitleName);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(title);
  }
  let changed = 0;
  for (const game of games) {
    if (!PSN_PLATFORMS.has(game.p)) continue;
    const lists = byName.get(normalize(PSN_NAME_ALIASES[game.t] || game.t));
    if (!lists) {
      if (game.actualHours || game.s === "playing" || game.s === "done") log.push(`PSN: no trophy list for "${game.t}"`);
      continue;
    }
    const service = game.p === "ps5" ? "trophy2" : "trophy";
    const preferred = lists.filter(t => t.npServiceName === service);
    const title = (preferred.length ? preferred : lists).reduce((a, b) =>
      trophyCount(b.earnedTrophies) > trophyCount(a.earnedTrophies) ? b : a);
    // A summary without its trophy counts is a bad response: keep the counts already stored.
    if (!title.definedTrophies || !title.earnedTrophies) { log.push(`PSN: trophy counts missing for "${game.t}"`); continue; }
    matched.push({ game, title });

    // PSN's progress weights trophy types. The tracker counts each trophy once.
    const earned = trophyCount(title.earnedTrophies), total = trophyCount(title.definedTrophies);
    const pct = total ? Math.round(earned / total * 100) : 0;
    // Only the game's own platform list can award its platinum: a PS4 list used as a fallback
    // must not mark a PS5 record (whose own list may show up later without one).
    const promote = title.npServiceName === service && Number(title.earnedTrophies?.platinum) >= 1
      && (game.mastery == null || game.mastery === "in-progress");
    if (game.achPct !== pct || game.achCount?.[0] !== earned || game.achCount?.[1] !== total || promote) {
      game.achPct = pct;
      game.achCount = [earned, total];
      if (promote) game.mastery = "platinum";
      changed++;
    }
  }
  return { changed, matched };
}

// `sink.matched`, when passed, receives the matched { game, title } pairs (for ach-locked.json).
export async function syncPsnTrophies(games, token, existingRows, log, warnings, sink = {}) {
  const rows = [];
  const warn = message => {
    log.push(`PSN trophies failed: ${message}`);
    warnings.push(`PS5 trophies not updated: ${message}`);
  };
  try {
    const titles = await psnTrophyTitles(token);
    const { changed, matched } = applyPsnTrophies(games, titles, log);
    sink.matched = matched;
    log.push(`PSN trophies: ${matched.length} matched, ${changed} updates`);
    // Per list: how many unlocks are logged and the newest one's time. A list is fetched again
    // only when it has more earned trophies than logged rows AND changed after the newest row,
    // so an earned trophy PSN gives no date for can't cause a refetch every day.
    const logged = new Map(), newest = new Map();
    for (const { key, ts } of existingRows) {
      if (!key || !key.startsWith("psn:")) continue;
      const id = key.split(":")[1];
      logged.set(id, (logged.get(id) || 0) + 1);
      newest.set(id, Math.max(newest.get(id) || 0, ts || 0));
    }
    const attempted = new Set();
    for (const { game, title } of matched) {
      const id = title.npCommunicationId;
      if (attempted.has(id) || game.achCount[0] <= (logged.get(id) || 0)) continue;
      const changedAt = Math.floor(Date.parse(title.lastUpdatedDateTime) / 1000);
      if (logged.get(id) && Number.isFinite(changedAt) && changedAt <= newest.get(id)) continue;
      if (attempted.size) await new Promise(r => setTimeout(r, 300));
      attempted.add(id);
      try {
        const { defs, mine } = await psnTrophyDetails(token, title);
        rows.push(...psnUnlockRows(game, title, defs, mine));
      } catch (e) {
        // A sign-in that expires mid-run fails every remaining game the same way: warn once, stop.
        if (e.status === 401 || e.status === 403) { warn(e.message); break; }
        warn(`"${game.t}": ${e.message}`);
      }
    }
  } catch (e) {
    warn(e.message);
  }
  return rows;
}

// ─── Switch ─────────────────────────────────────────────
// switch-play.json: {"version":1, "player": "<nickname counted>", "days": {"2027-01-04": {"Title": minutes}}}
export const SWITCH_PLATFORMS = new Set(["switch", "switch2"]);
// Tracker title -> the title Nintendo's play history uses, where normalize() alone can't match them.
export const SWITCH_NAME_ALIASES = {
  "Zelda: Ocarina of Time (2026)": "The Legend of Zelda: Ocarina of Time",
  "Zelda: Breath of the Wild": "The Legend of Zelda: Breath of the Wild – Nintendo Switch 2 Edition",
  "The Witcher 3: Wild Hunt - Remastered": "The Witcher 3: Wild Hunt — Remastered",
  "Pokemon LeafGreen": "Pokémon LeafGreen Version",
  "Plants vs. Zombies: Replanted": "Plants vs. Zombies: Replanted for Nintendo Switch™ 2",
};

// Total tracked hours per tracked Switch game, as `trackedH`. Returns the number changed.
export function applySwitchPlay(games, play, log = []) {
  if (!play || !play.days) return 0;
  const mins = new Map(), lastDay = new Map();
  for (const [date, day] of Object.entries(play.days))
    for (const [name, m] of Object.entries(day)) {
      const k = normalize(name), n = Number(m) || 0;
      mins.set(k, (mins.get(k) || 0) + n);
      if (n > 0 && (!lastDay.get(k) || date > lastDay.get(k))) lastDay.set(k, date);
    }
  let changed = 0;
  const seen = new Set();
  for (const g of games) {
    if (!SWITCH_PLATFORMS.has(g.p)) continue;
    const k = normalize(SWITCH_NAME_ALIASES[g.t] || g.t);
    if (!mins.has(k)) continue;
    seen.add(k);
    const h = r1(mins.get(k) / 60);
    if (g.trackedH !== h) { g.trackedH = h; changed++; }
    const lp = lastDay.get(k);
    if (lp && (!g.lastPlayed || lp > g.lastPlayed)) { g.lastPlayed = lp; changed++; }
  }
  for (const k of mins.keys()) if (!seen.has(k)) log.push(`Switch: played "${k}" but no tracked Switch game has that title`);
  return changed;
}

// ─── Recent play, for the play check (sync-apis.mjs buildPlayCheck) ──
// The last `days` days of console play as [{title, src, mins?, lastPlayed}]: the Switch log's
// minutes, and for PlayStation the last-played date of every title plus, for tracked games, the
// minutes the ledger saw their lifetime hours grow (PSN only reports lifetime totals).
export function consoleRecent({ play, psnTitles = [], ledger, games = [] }, today = new Date(), days = 14) {
  const cutoff = new Date(today.getTime() - days * 86400000).toISOString().slice(0, 10);
  const out = [];
  if (play && play.days) {
    const by = new Map();
    for (const [date, day] of Object.entries(play.days)) {
      if (date < cutoff) continue;
      for (const [name, m] of Object.entries(day)) {
        const n = Number(m) || 0; if (!n) continue;
        const x = by.get(name) || { title: name, src: "switch", mins: 0, lastPlayed: null };
        x.mins += n; if (!x.lastPlayed || date > x.lastPlayed) x.lastPlayed = date;
        by.set(name, x);
      }
    }
    out.push(...by.values());
  }
  if (psnTitles.length) {
    const grew = new Map();
    if (ledger && ledger.days) {
      const dates = Object.keys(ledger.days).sort();
      const now = ledger.days[dates[dates.length - 1]] || {};
      const base = [...dates].reverse().find((d) => d <= cutoff) || dates[0];
      for (const g of games) if (PSN_PLATFORMS.has(g.p) && now[g.id] != null) {
        const was = (ledger.days[base] || {})[g.id];
        if (was != null && now[g.id] > was) grew.set(normalize(g.t), Math.round((now[g.id] - was) * 60));
      }
    }
    const seen = new Set();
    for (const t of psnTitles) {
      const name = t.name || t.localizedName, k = normalize(name), lp = (t.lastPlayedDateTime || "").slice(0, 10);
      if (!lp || lp < cutoff || seen.has(k)) continue;
      seen.add(k);
      out.push({ title: name, src: "ps5", ...(grew.get(k) ? { mins: grew.get(k) } : {}), lastPlayed: lp });
    }
  }
  return out;
}
