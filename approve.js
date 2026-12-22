/* The rules behind approve.html, DOM-free (scripts/approve.test.mjs).
   When Jonny tells Claude about a game, the Home Hub (home-hub tracker_log.py) can't save it. It sends
   his phone a link to approve.html with the wanted change in the part after the #, and nothing else
   holds that change: no approval, no save. The link is a request, not a key. What guards the save is
   the Worker, which takes it only from a device unlocked with Face ID (worker/auth.mjs).
   Anyone can write such a link, so the page treats it as untrusted: it refuses any field it couldn't
   show, and it sends exactly what it shows.
     #<base64url of {v:1, at:<unix seconds>, n:<random>, id:<game id, absent for a new game>,
        copy:<true when a second copy is meant>, set:{<games.json fields>}}> */
(function (root) {
  'use strict';
  var MAX_AGE_H = 24;
  var STATUS = { playing: 'Playing', ongoing: 'Ongoing', queue: 'Up Next', soon: 'Someday', done: 'Done', dropped: 'Dropped' };
  var PLATFORM = { steam: 'Steam', steamdeck: 'Steam Deck', pc: 'PC (not Steam)', ps5: 'PS5', switch: 'Switch', switch2: 'Switch 2', ayn: 'AYN Thor', retro: 'Retro', wiiu: 'Wii U', mobile: 'Mobile' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Everything a link may change, in the order it is shown. cy and cm share the "Finished" row.
  var FIELDS = [['t', 'Title'], ['p', 'Platform'], ['s', 'Status'], ['cy', 'Finished'], ['r', 'Rating'], ['mastery', 'Mastery'],
    ['start', 'Started'], ['queued', 'Queued'], ['release', 'Release date'], ['diff', 'Difficulty'], ['casual', 'Casual'],
    ['gotmFlair', 'Club flair'], ['note', 'Note']];
  var KNOWN = FIELDS.map(function (f) { return f[0]; }).concat('cm');
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  function decode(hash) {
    var s = String(hash || '').replace(/^#/, '').replace(/-/g, '+').replace(/_/g, '/');
    var bin = atob(s);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0); })));
  }

  // -> { ask } or { error }. `now` in ms.
  function parse(hash, now) {
    var a;
    try { a = decode(hash); } catch (e) { a = null; }
    if (!a || a.v !== 1 || typeof a.n !== 'string' || !/^[\w-]{8,64}$/.test(a.n) || !Number.isInteger(a.at)
        || !a.set || typeof a.set !== 'object' || Array.isArray(a.set)) return { error: "This link isn't complete. Ask Claude to send it again." };
    var keys = Object.keys(a.set), adding = !has(a, 'id');
    if (!keys.length || !keys.every(function (k) { return KNOWN.indexOf(k) >= 0; })
        || !keys.every(function (k) { var v = a.set[k]; return v === null || ['string', 'number', 'boolean'].indexOf(typeof v) >= 0; })
        || has(a.set, 'cy') !== has(a.set, 'cm')
        || (adding ? !(typeof a.set.t === 'string' && a.set.t.trim() && has(PLATFORM, a.set.p) && has(STATUS, a.set.s))
                   : !(Number.isInteger(a.id) && !has(a.set, 't') && !has(a.set, 'p')))) {
      return { error: "This link asks for something this page can't save." };
    }
    if (now / 1000 - a.at > MAX_AGE_H * 3600) return { error: 'This one is more than a day old, so it expired. Nothing was saved. Ask Claude to send it again.' };
    return { ask: a };
  }

  function show(key, g) {
    var v = g[key];
    if (key === 'cy') return v ? (MONTHS[g.cm] ? MONTHS[g.cm] + ' ' : '') + v : 'not set';
    if (key === 's') return STATUS[v] || String(v);
    if (key === 'p') return PLATFORM[v] || String(v);
    if (key === 'r') return v ? v + '/10' : 'unrated';
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    return v == null || v === '' ? 'not set' : String(v);
  }

  var same = function (a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); };

  // What to show and what to send: { title, sub, adding, rows: [[label, before, after]], path, body }, or { error }.
  function plan(ask, games) {
    var set = ask.set, adding = !has(ask, 'id'), old = {}, next = {}, k;
    if (adding) {
      if (!ask.copy && games.some(function (g) { return same(g.t, set.t); })) return { error: set.t.trim() + ' is already in your tracker, so there is nothing to add.' };
    } else {
      old = games.filter(function (g) { return g.id === ask.id; })[0];
      if (!old) return { error: "That game isn't in your tracker. If you just added it, give the page a few minutes and open this again. Nothing was saved." };
    }
    for (k in old) next[k] = old[k];
    for (k in set) next[k] = set[k];
    var rows = FIELDS.filter(function (f) { return has(set, f[0]) && !(adding && f[0] === 't'); }).map(function (f) {
      return [f[1], adding ? null : show(f[0], old), show(f[0], next)];
    }).filter(function (r) { return r[1] !== r[2]; });
    if (!rows.length) return { error: old.t + ' already says that, so there is nothing to save.' };
    var body = adding ? { g: null, y: null } : { id: ask.id };       // every record carries g and y; the backfill fills them
    for (k in set) body[k] = set[k];
    return { title: adding ? set.t.trim() : old.t, sub: adding ? 'New game' : PLATFORM[old.p] || old.p, adding: adding,
      rows: rows, path: adding ? '/games/add' : '/games/edit', body: body };
  }

  var api = { parse: parse, plan: plan, MAX_AGE_H: MAX_AGE_H, STATUS: STATUS, PLATFORM: PLATFORM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GTApprove = api;
})(typeof window !== 'undefined' ? window : globalThis);
