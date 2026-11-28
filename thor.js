// Thor Watch helpers for thor.html (and the Node tests in scripts/thor.test.mjs). DOM-free.
//
// thor.json is written by the Home Hub (home-hub thor_publish.py), never by hand. It's an inbox:
//   inbox   the big finds you haven't decided on (one per project, newest first)
//   more    the smaller finds (tools, companions), also undecided
//   tinker  the projects you chose to tinker with: {mute_key, game, since, latest, url, link_ok, updated}
//   items   the finds those lists name: {title, game, mute_key, kind, cat, detail, url, link_ok, hope, ...}
// A choice is written to thor-decisions.json by the Worker (/thor/decide) under the project's mute_key;
// the hub reads it back, so a decided project leaves the inbox for good and undecided ones age out.
//
// "Do I already have this?" is fuzzy on purpose and says so on the page ("Looks like you own it"):
// a Thor port's name ("Donkey Kong 64: Recompiled, Android & Dual Screen") never matches a library
// title exactly. Two shared significant words that cover most of the shorter name count as a match;
// a one-word name has to equal a one-word title, and sequel numbers have to agree.
(function (root) {
  const STOP = new Set(['the', 'for', 'and', 'with', 'from', 'port', 'ported', 'android', 'native', 'thor', 'ayn',
    'edition', 'recomp', 'recompiled', 'decomp', 'dual', 'screen', 'duo', 'release', 'version', 'enhanced', 'companion',
    'legend', 'of', 'remastered', 'remaster', 'definitive', 'launcher', 'build']);

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[™®©]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function sig(s) {
    return new Set(norm(s).split(' ').filter(w => w.length >= 3 && !STOP.has(w)));
  }
  // Sequel markers (numbers, roman numerals) have to agree: Dark Souls II is not Dark Souls III.
  const ROMAN = new Set(['ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix', 'xi', 'xii', 'xiii']);
  function marks(s) {
    return norm(s).split(' ').filter(w => /^\d+$/.test(w) || ROMAN.has(w)).sort().join(' ');
  }
  function sameGame(a, b) {
    const A = sig(a), B = sig(b);
    if (!A.size || !B.size || marks(a) !== marks(b)) return false;
    let shared = 0;
    for (const w of A) if (B.has(w)) shared++;
    const small = Math.min(A.size, B.size);
    if (small === 1) return A.size === 1 && B.size === 1 && shared === 1;
    return shared >= 2 && shared / small >= 0.6;
  }
  // The tracked game (any status) this item is about, or null.
  function findTracked(name, games) {
    return (games || []).find(g => sameGame(name, g.t)) || null;
  }
  // The Steam or RetroAchievements library entry this item is about: {title, where} or null.
  function findOwned(name, library) {
    const lib = library || {};
    for (const s of lib.steam || []) if (sameGame(name, s.name)) return { title: s.name, where: 'Steam' };
    for (const r of lib.ra || []) if (sameGame(name, r.title)) return { title: r.title, where: r.console || 'RetroAchievements' };
    return null;
  }
  // The finds a list names, in order, each with its key.
  function listOf(doc, part) {
    return (((doc && doc[part]) || [])).map(k => ({ key: k, ...((doc.items || {})[k] || {}) })).filter(it => it.title != null);
  }
  // Worth an "Add to Up Next"? Only games: a GAFT game page or a watched project's release, not tools.
  function isGame(it) {
    return !!it && (it.kind === 'release' || it.cat === 'game');
  }
  // Apply a choice to the loaded document straight away (the hub catches up on its next run).
  function decideLocal(doc, it, d, today) {
    const drop = (part) => { doc[part] = (doc[part] || []).filter(k => (doc.items[k] || {}).mute_key !== it.mute_key); };
    drop('inbox'); drop('more');
    doc.tinker = (doc.tinker || []).filter(t => t.mute_key !== it.mute_key);
    if (d === 'tinker') doc.tinker.unshift({ mute_key: it.mute_key, game: it.game, since: today, latest: it.key || null,
      url: it.url || '', link_ok: it.link_ok !== false, updated: false });
    return doc;
  }

  // Apply thor-decisions.json (what the Worker saved) on top of thor.json, so a choice sticks the moment
  // it's saved, even before the hub republishes thor.json (it reads the same file every 30 minutes).
  // Decided projects leave the inbox and smaller finds; "tinker" ones join the Tinker list if the hub
  // hasn't put them there yet; "pass" takes one off it.
  function applyDecisions(doc, decisions) {
    for (const [key, dec] of Object.entries(decisions || {})) {
      if (!dec || (dec.d !== 'tinker' && dec.d !== 'pass')) continue;
      const found = Object.entries(doc.items || {}).find(([, x]) => x.mute_key === key);
      const it = found ? { key: found[0], ...found[1] } : { key: null, mute_key: key, game: dec.t, url: dec.url || '', link_ok: true };
      if (dec.d === 'tinker' && (doc.tinker || []).some(t => t.mute_key === key)) {
        // Already on the hub's Tinker list (with its newest link and "updated" flag): just clear the inbox.
        for (const part of ['inbox', 'more']) doc[part] = (doc[part] || []).filter(k => (doc.items[k] || {}).mute_key !== key);
      } else {
        decideLocal(doc, { ...it, game: dec.t || it.game }, dec.d, dec.at || '');
      }
    }
    return doc;
  }
  // How many need a look: undecided inbox finds plus Tinker-list projects with a new release.
  function waiting(doc) {
    return (doc.inbox || []).length + (doc.tinker || []).filter(t => t.updated).length;
  }

  const api = { norm, sig, sameGame, findTracked, findOwned, listOf, isGame, decideLocal, applyDecisions, waiting };
  root.GTThor = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
