/* The rules behind approve.html, DOM-free (scripts/approve.test.mjs).
   When Jonny tells Claude about a game, the Home Hub (home-hub tracker_log.py) can't save it. It sends
   his phone a link to approve.html with the wanted change in the part after the #, and nothing else
   holds that change: no approval, no save. The link is a request, not a key. What guards the save is
   the Worker, which takes it only from a device unlocked with Face ID (worker/auth.mjs).
   Anyone can write such a link, so the page treats it as untrusted: it refuses any field or value it
   couldn't show or games.json couldn't hold (scripts/validate-games.mjs), and it sends exactly what it shows.
     a change:  {v:1, at:<unix seconds>, n:<random>, id:<game id>, set:{<fields>}, was:{<the same fields before>}}
     a new game: {v:1, at, n, copies:<games already tracked under this title>, set:{<fields>}}
   as base64url. `was` and `copies` make a link good for one save on any device: once it is saved, or the
   game changes some other way, they no longer match the tracker and the page refuses it. */
(function (root) {
  'use strict';
  var MAX_AGE_H = 24, CLOCK_SLACK_S = 300, TEXT_MAX = 600;      // text: room for the hub's 300, however it counts an emoji
  var STATUS = { playing: 'Playing', ongoing: 'Ongoing', queue: 'Up Next', soon: 'Someday', done: 'Done', dropped: 'Dropped' };
  var PLATFORM = { steam: 'Steam', steamdeck: 'Steam Deck', pc: 'PC (not Steam)', ps5: 'PS5', switch: 'Switch', switch2: 'Switch 2', ayn: 'AYN Thor', retro: 'Retro', wiiu: 'Wii U', mobile: 'Mobile' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Everything a link may change, in the order it is shown. cy and cm share the "Finished" row.
  var FIELDS = [['t', 'Title'], ['p', 'Platform'], ['s', 'Status'], ['cy', 'Finished'], ['r', 'Rating'], ['mastery', 'Mastery'],
    ['start', 'Started'], ['queued', 'Queued'], ['release', 'Release date'], ['diff', 'Difficulty'], ['casual', 'Casual'],
    ['gotmFlair', 'Club flair'], ['note', 'Note']];
  var MASTERY = ['in-progress', 'mastered', 'platinum', '100pct'];
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  // What each field may hold, by type and range. A field that isn't here can't be in a link.
  function whole(lo, hi) { return function (v) { return Number.isInteger(v) && v >= lo && v <= hi; }; }
  function text(v) { return typeof v === 'string' && !!v.trim() && v.length <= TEXT_MAX; }
  function bool(v) { return typeof v === 'boolean'; }
  function oneOf(o) { return function (v) { return typeof v === 'string' && has(o, v); }; }
  function orNull(test) { return function (v) { return v === null || test(v); }; }
  function date(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    var d = new Date(v + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === v;
  }
  var VALID = { t: text, p: oneOf(PLATFORM), s: oneOf(STATUS), r: whole(0, 10), cy: orNull(whole(1970, 2100)), cm: orNull(whole(0, 11)),
    mastery: orNull(function (v) { return MASTERY.indexOf(v) >= 0; }), diff: orNull(whole(1, 5)), casual: bool, gotmFlair: bool,
    start: orNull(date), queued: orNull(date), release: orNull(date), note: orNull(text) };
  var isObject = function (o) { return !!o && typeof o === 'object' && !Array.isArray(o); };

  function decode(hash) {
    var s = String(hash || '').replace(/^#/, '').replace(/-/g, '+').replace(/_/g, '/');
    var bin = atob(s);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0); })));
  }

  // Too old, or dated in the future (which would otherwise never expire). `now` in ms.
  function expired(ask, now) {
    var age = now / 1000 - ask.at;
    if (age > MAX_AGE_H * 3600) return 'This one is more than a day old, so it expired. Nothing was saved. Ask Claude to send it again.';
    if (age < -CLOCK_SLACK_S) return "This link's date is in the future, so it can't be trusted. Nothing was saved. Ask Claude to send it again.";
    return null;
  }

  // -> { ask } or { error }.
  function parse(hash, now) {
    var a;
    try { a = decode(hash); } catch (e) { a = null; }
    if (!isObject(a) || a.v !== 1 || typeof a.n !== 'string' || !/^[\w-]{8,64}$/.test(a.n) || !Number.isInteger(a.at)
        || !isObject(a.set)) return { error: "This link isn't complete. Ask Claude to send it again." };
    var set = a.set, keys = Object.keys(set), adding = !has(a, 'id');
    if (!keys.length || !keys.every(function (k) { return has(VALID, k) && VALID[k](set[k]); })
        || has(set, 'cy') !== has(set, 'cm') || (set.cy === null && set.cm !== null)
        || (adding ? !(has(set, 't') && has(set, 'p') && has(set, 's') && Number.isInteger(a.copies) && a.copies >= 0)
                   : !(Number.isInteger(a.id) && !has(set, 't') && !has(set, 'p') && isObject(a.was)
                       && keys.every(function (k) { return has(a.was, k); })))) {
      return { error: "This link asks for something this page can't save." };
    }
    var late = expired(a, now);
    return late ? { error: late } : { ask: a };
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

  var orNil = function (v) { return v === undefined ? null : v; };

  // What to show and what to send: { title, sub, adding, rows: [[label, before, after]], path, body }, or { error }.
  // Only what gets a row goes in the body.
  function plan(ask, games) {
    var set = ask.set, adding = !has(ask, 'id'), old = {}, next = {}, k;
    if (adding) {
      var copies = games.filter(function (g) { return same(g.t, set.t); }).length;
      if (copies > ask.copies) return { error: set.t.trim() + (ask.copies ? ' was added since you asked, so there is nothing to add.' : ' is already in your tracker, so there is nothing to add.') };
    } else {
      old = games.filter(function (g) { return g.id === ask.id; })[0];
      if (!old) return { error: "That game isn't in your tracker. If you just added it, give the page a few minutes and open this again. Nothing was saved." };
    }
    for (k in old) next[k] = old[k];
    for (k in set) next[k] = set[k];
    var fields = FIELDS.filter(function (f) { return has(set, f[0]) && (adding || show(f[0], old) !== show(f[0], next)); });
    if (!fields.length) return { error: old.t + ' already says that, so there is nothing to save.' };
    if (!adding && Object.keys(set).some(function (k) { return orNil(old[k]) !== ask.was[k]; })) {
      return { error: old.t + ' has changed in your tracker since you asked, so this one is out of date. Nothing was saved. Ask Claude again if you still want it.' };
    }
    var body = adding ? { g: null, y: null } : { id: ask.id };       // every record carries g and y; the backfill fills them
    fields.forEach(function (f) { body[f[0]] = set[f[0]]; if (f[0] === 'cy') body.cm = set.cm; });
    return { title: adding ? set.t.trim() : old.t, sub: adding ? 'New game' : PLATFORM[old.p] || old.p, adding: adding,
      rows: fields.filter(function (f) { return !(adding && f[0] === 't'); }).map(function (f) { return [f[1], adding ? null : show(f[0], old), show(f[0], next)]; }),
      path: adding ? '/games/add' : '/games/edit', body: body };
  }

  var api = { parse: parse, expired: expired, plan: plan, MASTERY: MASTERY, STATUS: STATUS, PLATFORM: PLATFORM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GTApprove = api;
})(typeof window !== 'undefined' ? window : globalThis);
