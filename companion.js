// Second-screen companion helpers for companion.html (and scripts/companion.test.mjs). DOM-free.
// Loads after pick.js (GTPick.normTitle, parseHltb) and hunts.js (GTHunts.norm, unlockedBy).
//
// The page shows one game at a time as a "view": { key, g, src, ref, title }.
//   g     the tracker's record, or null for a game it doesn't have
//   src, ref   where its achievements live (ra game id, steam appid, psn list id), or null
//   key   what its notes are filed under in the Worker: "id:<tracker id>", else "<src>:<ref>"
//
// Which game: his pin if he picked one, else what the live check says he's playing, else the game
// he's played most recently in Now Playing. A Steam game only counts as playing when the tracker has it in
// Now Playing or Ongoing, because ASF farming cards looks exactly like playing it.
(function (root) {
  const P = root.GTPick, H = root.GTHunts;
  const ACTIVE_MIN = 10, RECENT_MIN = 6 * 60;      // RetroAchievements hears from the emulator every few minutes
  const IN_PLAY = ['playing', 'ongoing'], RA_PLATS = ['ayn', 'retro'], STEAM_PLATS = ['steam', 'steamdeck'];
  const CAPSTONE = /\b(all|every)( of the)?( the)?( other)? (achievements?|trophies|trophy)\b/i;   // the same rule as sitting.js

  const cleanTitle = (t) => String(t || '').replace(/^(~[^~]+~\s*)+/, '');
  const norm = (t) => P.normTitle(cleanTitle(t));

  // Exact titles only, on the right kind of platform: Oracle of Ages must never open Seasons.
  function trackedFor(src, ref, title, games, locked) {
    const rows = (locked && locked.games) || {};
    const hit = games.find(g => rows[g.id] && rows[g.id].src === src && String(rows[g.id].ref) === String(ref));
    if (hit) return hit;
    // A game with a live view names its tracker record outright: the site's title is often longer.
    const mod = root.GTLive && root.GTLive.forRef(src, ref), named = mod && games.find(g => g.id === mod.id);
    if (named) return named;
    const plats = src === 'ra' ? RA_PLATS : STEAM_PLATS, want = norm(title);
    const same = want ? games.filter(g => plats.includes(g.p) && norm(g.t) === want) : [];
    return same.find(g => IN_PLAY.includes(g.s)) || same[0] || null;
  }
  function refFor(g, locked, library) {
    const row = locked && locked.games && locked.games[g.id];
    if (row) return { src: row.src, ref: row.ref };
    const mod = root.GTLive && root.GTLive.games.find(m => m.id === g.id);
    if (mod) return { src: 'ra', ref: mod.ref };
    const lib = library || {}, want = norm(g.t);
    if (RA_PLATS.includes(g.p)) {
      const all = lib.ra || [], r = all.find(x => P.normTitle(x.title) === want) || all.find(x => norm(x.title) === want);
      if (r) return { src: 'ra', ref: r.gameId };
    }
    if (STEAM_PLATS.includes(g.p)) {
      const s = (lib.steam || []).find(x => P.normTitle(x.name) === want);
      if (s) return { src: 'steam', ref: s.appid };
    }
    return { src: null, ref: null };
  }
  const viewOf = (g, locked, library) => ({ key: `id:${g.id}`, g, title: g.t, ...refFor(g, locked, library) });
  function viewOfLive(src, n, games, locked) {
    const g = trackedFor(src, n.ref, n.title, games, locked);
    return { key: g ? `id:${g.id}` : `${src}:${n.ref}`, g, title: g ? g.t : cleanTitle(n.title), src, ref: n.ref };
  }

  // What he's playing: { view, live: is it running right now } or null when nothing says.
  function playingNow(now, { games, locked }, at = Date.now()) {
    const ra = now && now.ra, steam = now && now.steam;
    const age = ra && ra.at ? (at - Date.parse(ra.at)) / 60000 : Infinity;
    if (age <= ACTIVE_MIN) return { view: viewOfLive('ra', ra, games, locked), live: true };
    if (steam) {
      const view = viewOfLive('steam', steam, games, locked);
      if (view.g && IN_PLAY.includes(view.g.s)) return { view, live: true };
    }
    if (age <= RECENT_MIN) return { view: viewOfLive('ra', ra, games, locked), live: false };
    return null;
  }
  function choices(games) {
    return games.filter(g => IN_PLAY.includes(g.s))
      .sort((a, b) => (a.s === 'playing' ? 0 : 1) - (b.s === 'playing' ? 0 : 1) || String(b.lastPlayed || '').localeCompare(String(a.lastPlayed || '')));
  }

  // The page's menu: those, after any game with a live view that isn't among them. A finished one is
  // still played for its achievements, and its Live tab is where the bridge app gets connected.
  function menu(games) {
    const list = choices(games), mods = (root.GTLive && root.GTLive.games) || [];
    return [...mods.map(m => games.find(g => g.id === m.id)).filter(g => g && !list.includes(g)), ...list];
  }

  // Easiest = the most players have it. No rarity goes after everything known, one nobody has
  // (usually broken) after that, and "get all the others" is last because it can't be gone after.
  function easiest(left) {
    const tier = (a) => CAPSTONE.test(a.d || '') ? 3 : a.pct == null ? 1 : a.pct <= 0 ? 2 : 0;
    return [...(left || [])].sort((a, b) => tier(a) - tier(b) || (b.pct || 0) - (a.pct || 0) || a.n.localeCompare(b.n));
  }
  // The list to show: live when the source answered, else the daily sync's.
  // A `casual` game keeps its achievements to itself, here as everywhere else.
  // The daily list can be older than the unlock log (a failed sync keeps the last good one).
  // RetroAchievements lists count hardcore unlocks unless `hardcore` is off: softcore-only ones are still to do.
  function listFor(view, live, locked, unlocks, { hardcore = true } = {}) {
    if (view.g && view.g.casual) return { from: null, n: null, left: [], mins: live && live.src === view.src && String(live.ref) === String(view.ref) ? live.mins : null };
    if (live && live.src === view.src && String(live.ref) === String(view.ref)) {
      const left = hardcore ? live.left : live.left.filter(a => !a.soft);
      return { from: 'live', n: [live.n[0] + live.left.length - left.length, live.n[1]], left: easiest(left), mins: live.mins, box: live.box || null };
    }
    const row = view.g && locked && locked.games && locked.games[view.g.id];
    if (row) {
      const got = H.unlockedBy(view.g.id, hardcore ? (unlocks || []).filter(u => u.hc !== false) : unlocks), left = row.left.filter(a => !got[H.norm(a.n)]), soft = (hardcore && row.soft) || [];
      return { from: 'sync', at: row.at, n: [Math.min(row.n[1], row.n[0] + row.left.length - left.length) - soft.length, row.n[1]], left: easiest([...left, ...soft]), mins: null };
    }
    return { from: null, n: (view.g && view.g.achCount) || null, left: [], mins: null };
  }
  // What came off the list since the last look at the same game.
  function justUnlocked(before, after) {
    if (!before || !after || before.from !== 'live' || after.from !== 'live' || after.n[0] <= before.n[0]) return [];
    const id = (a) => a.n + '|' + (a.d || ''), still = new Set(after.left.map(id));   // two can share a name (Majora's Mask has a pair)
    return before.left.filter(a => !still.has(id(a))).map(a => a.n);
  }
  const guideFor = (view, hunts) => (view.g && (hunts || []).find(x => x.id === view.g.id)) || null;
  function cardsFor(view, hunts) {   // a guide can be only a way to the credits, with no achievement cards
    const h = guideFor(view, hunts);
    return new Map(((h && h.parts) || []).flatMap(p => p.a).map(a => [H.norm(a.n), a]));
  }
  // His route through the game's guide (hunts.js, goalOf): { beat, next: the step or card to do now or
  // null, key: its tick in the guide, n: [done, total], way: norm names worth grabbing on the way to
  // the credits, or null when he's going for everything }. Null without a guide.
  function routeFor(view, hunts, unlocks, list, ticks, told = null) {
    const h = guideFor(view, hunts);
    if (!h || view.g.casual) return null;
    const beat = H.goalOf(h, view.g) === 'beat', names = [...((h.parts || []).flatMap(p => p.a).map(a => a.n)), ...(h.beat ? h.beat.parts : []).flatMap(p => p.a).map(a => a.ach).filter(Boolean)];
    // The live list is newer than the daily log: what's no longer on it is his.
    // An answer with no achievements in it says nothing, and must not read as all of them earned.
    const whole = list && list.from === 'live' && list.n && list.n[1] > 0 && (list.left.length > 0 || list.n[0] >= list.n[1]);
    const left = whole ? new Set(list.left.map(a => H.norm(a.n))) : null;
    const log = [...(unlocks || []), ...(left ? names.filter(n => !left.has(H.norm(n))).map(name => ({ id: h.id, name, ts: 0 })) : [])];
    const pr = beat ? H.beatProgress(h, view.g, log, ticks) : H.progress(h, view.g, log, ticks);
    const cards = pr.parts.flatMap(p => p.cards), at = cards.find(c => c.a === pr.next);
    // Where the save being played is in the story, by what the game itself says (`told`): his ticks and unlocks may be from another run.
    const story = h.beat && told ? H.beatProgress(h, null, [], told) : null;
    return { beat, story: story && story.next, next: pr.next, key: at ? at.key : null, n: [pr.earned, pr.total], way: beat && (h.beat.grab || []).length ? new Set(h.beat.grab.map(H.norm)) : null };
  }

  const round = (h) => h >= 10 ? Math.round(h) : Math.round(h * 10) / 10;
  // How far in: { played, est, share (0..1, null without both), over, text }.
  // Played prefers the longest number that is really his: the tracker's hours, Switch hours logged,
  // or RetroAchievements' own clock. The estimate is HowLongToBeat's, else IGDB's main story.
  function length(view, { mins = null, igdb = null, hltb = null } = {}) {
    if (view.g && /idle/i.test(view.g.g || '')) return { played: null, est: null, share: null, over: false, text: 'Idle game, hours not counted' };
    const g = view.g || {}, nums = [g.actualHours, g.trackedH, mins == null ? null : mins / 60].filter(x => typeof x === 'number' && x > 0);
    const played = nums.length ? Math.max(...nums) : null;
    const d = view.g && igdb && igdb[view.g.id], other = hltb && view.src === 'ra' ? Object.values(hltb).find(x => x.h && norm(x.t) === norm(view.title)) : null;
    const est = P.parseHltb(g.h) || (other && P.parseHltb(other.h)) || (d && d.ttb && d.ttb.normally) || null;
    if (g.s === 'ongoing') return { played, est: null, share: null, over: false, text: played ? `${round(played)}h played` : 'No end to reach' };
    const share = played && est ? played / est : null;
    const text = played && est ? `${round(played)}h of about ${round(est)}h` : est ? `Usually about ${round(est)}h` : played ? `${round(played)}h played` : 'No length known';
    return { played, est, share, over: share != null && share > 1, text };
  }

  // Notes for a view, open ones first, each with the key it's filed under: a game added to the
  // tracker later keeps the notes made while it only had its RetroAchievements id.
  function notesFor(view, doc) {
    const games = (doc && doc.games) || {}, keys = [...new Set([view.key, view.src && view.ref ? `${view.src}:${view.ref}` : null].filter(Boolean))];
    return keys.flatMap(key => ((games[key] || {}).notes || []).map(n => ({ ...n, key })))
      .sort((a, b) => !!a.done - !!b.done || String(b.at).localeCompare(String(a.at)));
  }

  // The time as this device writes it, without AM or PM, and the battery (a BatteryManager, null when the
  // browser doesn't share it) as a small drawing with its number. 20% or less, not charging, is low.
  function clock(at, cell, locale) {
    const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).formatToParts(at)
      .filter(p => p.type !== 'dayPeriod').map(p => p.value).join('').trim();
    if (!cell || !Number.isFinite(cell.level) || cell.level < 0 || cell.level > 1) return `<b>${time}</b>`;
    const pct = Math.round(cell.level * 100), low = pct <= 20 && !cell.charging;
    return `<b>${time}</b><span${low ? ' class="low"' : ''} role="img" aria-label="Battery ${pct}%${cell.charging ? ', charging' : low ? ', low' : ''}">`
      + `<svg viewBox="0 0 18 10" aria-hidden="true"><path class="rim" d="M1 0h14v1H1zM1 9h14v1H1zM0 1h1v8H0zM15 1h1v8h-1zM16 3h2v4h-2z"/><path class="fill" d="M2 2h${Math.max(1, Math.round(cell.level * 12))}v6H2z"/>`
      + `${cell.charging ? '<path class="bolt" d="M8 1h2v3h2v1h-1v1h-1v1H9v1H8v1H7V6H5V5h1V4h1V3h1z"/>' : ''}</svg><b>${pct}</b></span>`;
  }

  root.GTCompanion = { clock, cleanTitle, trackedFor, refFor, viewOf, viewOfLive, playingNow, choices, menu, easiest, listFor, justUnlocked, cardsFor, routeFor, length, notesFor };
})(typeof globalThis !== 'undefined' ? globalThis : this);
