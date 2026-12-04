// The Shelf: what Jonny owns, inside the Library tab. Replaced VideoGameTrackarr (2026-12).
//
// PRIVATE. Nothing about ownership is in this repo or any public file: the copies live in the
// Worker's KV (worker/shelf.mjs) and come back only to a device unlocked with Face ID. A visitor
// sees a locked card and nothing else, so never cache the shelf in localStorage or render it
// for a locked device.
//
// What it does:
//   - "Do I own it?": one search across the shelf and the Steam library (library.json, public
//     on purpose), for the moment you're holding a game in a store.
//   - The shelf by platform, with format (physical/digital) and kind (games / hardware) chips.
//     Tap a copy to edit it; "+ Add a copy" for new ones.
//   - "Tracked, not on your shelf": console games in the tracker with no copy, each with
//     + Digital / + Physical / Don't own, so the shelf fills itself from what you play.
//   - Shelf.ownedLine(g) gives the game sheet its "Owned" line.
//
// Steam games are never stored as copies: library.json already knows them.
// Loaded by index.html (uses its paintSheet, sheetTop, closeSheet, G, IGDB, PL) and by add.html
// (only Shelf.lookup, for the "you already own this" warning), after family-auth.js and
// worker-config.js.
var Shelf = (function () {
  var PLAT = { switch: 'Switch', switch2: 'Switch 2', wiiu: 'Wii U', wii: 'Wii', gc: 'GameCube', n64: 'N64',
    snes: 'SNES', nes: 'NES', gb: 'Game Boy', gbc: 'Game Boy Color', gba: 'GBA', ds: 'DS', '3ds': '3DS',
    ps5: 'PS5', ps4: 'PS4', ps3: 'PS3', ps2: 'PS2', ps1: 'PS1', psp: 'PSP', vita: 'Vita', xsx: 'Xbox Series',
    xone: 'Xbox One', x360: 'Xbox 360', xbox: 'Xbox', genesis: 'Genesis', pc: 'PC', mobile: 'Mobile', other: 'Other' };
  var RETRO = ['nes', 'snes', 'n64', 'gc', 'wii', 'gb', 'gbc', 'gba', 'ds', '3ds', 'genesis', 'ps1', 'ps2', 'ps3', 'psp', 'xbox', 'x360'];
  // A tracker game on this platform is owned by a copy on any of these.
  var COUNTS = { switch: ['switch', 'switch2'], switch2: ['switch2', 'switch'], ps5: ['ps5', 'ps4'], wiiu: ['wiiu'],
    retro: RETRO, pc: ['pc'], mobile: ['mobile'], ayn: RETRO };
  var REVIEW = { switch: 'switch', switch2: 'switch2', ps5: 'ps5', wiiu: 'wiiu' };   // tracker p -> default shelf p
  var KIND = { game: 'Games', hw: 'Hardware & accessories' };

  var data = null, steam = null, busy = false, err = '';
  var F = { q: '', p: 'all', f: 'all', k: 'game', review: false };

  var HOST = 'family-holocron.pages.dev';
  // index.html defines esc/foldText in a later script; add.html doesn't have them at all.
  function fold(x) { return String(x == null ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function h(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function unlocked() { return typeof FamilyAuth !== 'undefined' && FamilyAuth.canWrite(); }
  // "The Legend of Zelda: X" and the tracker's "Zelda: X" are one game.
  function norm(s) { return fold(s).replace(/^the /, '').replace(/^legend of zelda/, 'zelda').replace(/[^a-z0-9]/g, ''); }
  // "Cadence of Hyrule" (tracker) is "Cadence of Hyrule: Crypt of the NecroDancer..." (shelf).
  function head1(s) { return norm(String(s).split(/:| - /)[0]); }
  function words(q) { return fold(q).split(/\s+/).filter(Boolean); }
  function el(id) { return document.getElementById(id); }

  function api(path, body) {
    var init = body === undefined ? { headers: WORKER.headers(), cache: 'no-store' }
      : { method: 'POST', headers: WORKER.headers(), body: JSON.stringify(body) };
    return fetch(WORKER.url + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) { FamilyAuth.locked(); data = null; }
        if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
      });
    });
  }

  var waiting = [];
  function load(cb) {
    if (cb) waiting.push(cb);
    if (busy) return;
    if (!unlocked() || typeof WORKER === 'undefined' || !WORKER.url) { flush(); return render(); }
    busy = true; err = ''; render();
    var lib = steam ? Promise.resolve(steam)
      : fetch('library.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    Promise.all([api('/shelf'), lib]).then(function (res) {
      data = res[0]; steam = res[1] || {};
      if (!data.skip) data.skip = [];
    }, function (e) { err = e.message; }).then(function () { busy = false; render(); flush(); });
  }
  function flush() { var w = waiting; waiting = []; w.forEach(function (f) { f(); }); }

  // add.html: what you already own with this exact title (any platform), plus Steam.
  // Calls back with null when this device can't see the shelf.
  function lookup(title, cb) {
    if (!unlocked() || !String(title || '').trim()) return cb(null);
    var go = function () {
      if (!data) return cb(null);
      var n = norm(title);
      var mine = data.copies.filter(function (c) { return norm(c.t) === n || (String(title).indexOf(':') < 0 && n.length >= 6 && head1(c.t) === n); });
      cb({ copies: mine.map(copyLabel), steam: onSteam(title) });
    };
    if (data) go(); else load(go);
  }

  // Copies that count as owning tracker game g (same IGDB id, or same title), on a platform
  // that plays it.
  function copiesFor(g) {
    if (!data) return [];
    var plats = COUNTS[g.p] || null, d = (typeof IGDB !== 'undefined' && IGDB[g.id]) || null;
    var igdb = typeof g.igdb === 'number' ? g.igdb : (d && d.id), n = norm(g.t);
    return data.copies.filter(function (c) {
      if (c.k !== 'game') return false;
      if (plats && plats.indexOf(c.p) < 0) return false;
      return c.g === g.id || (igdb && c.igdb === igdb) || norm(c.t) === n ||
        (g.t.indexOf(':') < 0 && n.length >= 6 && head1(c.t) === n);
    });
  }
  function onSteam(t) {
    var n = norm(t);
    return ((steam && steam.steam) || []).filter(function (s) { return norm(s.name) === n; })[0] || null;
  }
  function copyLabel(c) {
    return (PLAT[c.p] || c.p) + ', ' + c.f + (c.ed ? ' (' + c.ed + ')' : '');
  }
  function ownedLine(g) {
    if (!data) return '';
    var list = copiesFor(g).map(copyLabel);
    if ((g.p === 'steam' || g.p === 'steamdeck') && onSteam(g.t)) list.unshift('Steam');
    return list.length ? '✓ ' + h(list.join(' · ')) : '';
  }

  function review() {
    if (!data || typeof G === 'undefined') return [];
    var skip = data.skip || [];
    return G.filter(function (g) {
      return REVIEW[g.p] && g.s !== 'soon' && skip.indexOf(g.id) < 0 && !copiesFor(g).length;
    });
  }

  // ─── Rendering ───────────────────────────────────────
  function render() {
    var box = el('shelf'); if (!box) return;
    if (!unlocked()) { data = null; box.innerHTML = lockedCard(); return; }
    if (!data) {
      box.innerHTML = head() + (err ? '<div class="empty">Couldn\'t load your shelf: ' + h(err) +
        ' <button type="button" class="sh-btn" onclick="Shelf.load()">Try again</button></div>'
        : '<div class="empty">' + (busy ? 'Opening your shelf…' : '') + '</div>');
      if (!busy && !err) load();
      return;
    }
    var hw = F.k === 'hw';
    var pool = data.copies.filter(function (c) { return hw ? c.k !== 'game' : c.k === 'game'; });
    var plats = ORDER().filter(function (p) { return pool.some(function (c) { return c.p === p; }); });
    if (F.p !== 'all' && plats.indexOf(F.p) < 0) F.p = 'all';
    var list = pool.filter(function (c) { return (F.p === 'all' || c.p === F.p) && (F.f === 'all' || c.f === F.f); });
    var phys = pool.filter(function (c) { return c.f === 'physical'; }).length;
    var rv = review();
    var nHw = data.copies.filter(function (c) { return c.k !== 'game'; }).length;
    box.innerHTML = head() +
      '<div class="own-check"><input type="search" id="own-q" class="search-box" placeholder="Do I own it? Type a title" aria-label="Do I own it? Search your shelf and Steam" autocomplete="off" value="' + h(F.q) + '" oninput="Shelf.set(\'q\', this.value)"><div id="own-res" aria-live="polite">' + ownResults() + '</div></div>' +
      // The Kind row only shows once there is hardware to switch to (a "Hardware 0" chip was noise).
      (nHw || F.k === 'hw' ? chips('k', [['game', KIND.game + '<small>' + (data.copies.length - nHw) + '</small>'], ['hw', KIND.hw + '<small>' + nHw + '</small>']], 'Kind') : '') +
      chips('f', [['all', 'Any format'], ['physical', 'Physical<small>' + phys + '</small>'], ['digital', 'Digital<small>' + (pool.length - phys) + '</small>']], 'Format') +
      chips('p', [['all', 'All platforms']].concat(plats.map(function (p) {
        return [p, h(PLAT[p]) + '<small>' + pool.filter(function (c) { return c.p === p; }).length + '</small>'];
      })), 'Platform') +
      '<div class="lib-count">' + list.length + ' cop' + (list.length === 1 ? 'y' : 'ies') + '</div>' +
      (F.p === 'all' && F.f === 'all' && !hw ? tiles(pool, plats) : groups(list)) +
      '<button type="button" class="sh-btn" onclick="Shelf.edit()">+ Add a copy</button>' +
      (rv.length ? reviewBlock(rv) : '');
    var q = el('own-q');
    if (q && F.focus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); F.focus = false; }
  }
  function ORDER() { return Object.keys(PLAT); }
  function head() {
    return '<h2 class="slabel" id="shelf-heading">Shelf <span class="shelf-lock" title="Only devices unlocked with Face ID see this">🔒 private</span></h2>';
  }
  function lockedCard() {
    var here = location.hostname === HOST;
    return head() + '<div class="empty-card"><span class="ec-ic" aria-hidden="true">🔒</span><div class="ec-txt"><b>Your shelf is private</b><span>' +
      (here ? 'Unlock with Face ID to see what you own.' : 'Open the tracker on ' + HOST + ' and unlock with Face ID to see it.') +
      '</span></div>' + (here ? '<button type="button" class="ec-act" onclick="Shelf.unlock()">Unlock</button>'
        : '<a class="ec-act" href="https://' + HOST + '/game-tracker/#/library">Open</a>') + '</div>';
  }
  function chips(key, opts, label) {
    return '<div class="lib-chips" role="group" aria-label="' + label + '">' + opts.map(function (o) {
      return '<button type="button" class="lib-chip" aria-pressed="' + (F[key] === o[0]) + '" onclick="Shelf.set(\'' + key + '\',\'' + o[0] + '\')">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  // The whole shelf is ~280 rows, far too long for a phone, so "All platforms" shows one tile
  // per platform and a tap opens that platform's list.
  function tiles(pool, plats) {
    return '<div class="shelf-tiles">' + plats.map(function (p) {
      var mine = pool.filter(function (c) { return c.p === p; });
      var ph = mine.filter(function (c) { return c.f === 'physical'; }).length;
      return '<button type="button" class="shelf-tile" onclick="Shelf.set(\'p\',\'' + p + '\')"><b>' + h(PLAT[p]) + '</b><span>' + mine.length +
        '</span><small>' + (ph === mine.length ? 'all physical' : ph ? ph + ' physical' : 'digital') + '</small></button>';
    }).join('') + '</div>';
  }
  function groups(list) {
    if (!list.length) return '<div class="empty">Nothing here yet.</div>';
    return ORDER().map(function (p) {
      var rows = list.filter(function (c) { return c.p === p; })
        .sort(function (a, b) { return a.t.localeCompare(b.t); });
      if (!rows.length) return '';
      return '<div class="shelf-plat"><h3>' + h(PLAT[p]) + ' <small>' + rows.length + '</small></h3>' + rows.map(row).join('') + '</div>';
    }).join('');
  }
  function row(c) {
    var sub = [c.ed, c.n].filter(Boolean).join(' · ');
    return '<button type="button" class="shelf-row" onclick="Shelf.edit(\'' + c.id + '\')"><span class="sr-t">' + h(c.t) +
      (sub ? '<small>' + h(sub) + '</small>' : '') + '</span><span class="sr-f sr-' + c.f + '">' + c.f + '</span></button>';
  }
  function ownResults() {
    var w = words(F.q);
    if (!w.length) return '';
    var hit = function (t) { var h = fold(t); return w.every(function (x) { return h.indexOf(x) >= 0; }); };
    var mine = data.copies.filter(function (c) { return hit(c.t); }).slice(0, 8).map(function (c) {
      return '<li><b>✓ ' + h(c.t) + '</b> <span>' + h(copyLabel(c)) + '</span></li>';
    });
    var st = ((steam && steam.steam) || []).filter(function (s) { return hit(s.name); }).slice(0, 5).map(function (s) {
      return '<li><b>✓ ' + h(s.name) + '</b> <span>Steam' + (s.hours ? ', ' + s.hours + 'h played' : ', never played') + '</span></li>';
    });
    var all = mine.concat(st);
    return all.length ? '<ul class="own-list">' + all.join('') + '</ul>'
      : '<div class="own-none">Not on your shelf or in Steam. Buy away.</div>';
  }
  function reviewBlock(rv) {
    return '<div class="shelf-review"><button type="button" class="cr" aria-expanded="' + F.review + '" onclick="Shelf.set(\'review\',' + !F.review + ')">' +
      '<span aria-hidden="true">' + (F.review ? '▼' : '▶') + '</span> Tracked, not on your shelf (' + rv.length + ')</button>' +
      (F.review ? '<p class="mut">Games you track on a console with no copy here. Tap what you have.</p>' + rv.map(function (g) {
        return '<div class="rv-row rv-stack"><span class="sr-t">' + h(g.t) + '<small>' + h(PL[g.p] || g.p) + '</small></span>' +
          '<span class="rv-acts"><button type="button" class="sh-btn" onclick="Shelf.quick(' + g.id + ',\'digital\')">+ Digital</button>' +
          '<button type="button" class="sh-btn" onclick="Shelf.quick(' + g.id + ',\'physical\')">+ Physical</button>' +
          '<button type="button" class="sh-btn" onclick="Shelf.skip(' + g.id + ')">Don\'t own</button></span></div>';
      }).join('') : '') + '</div>';
  }

  // ─── Actions ─────────────────────────────────────────
  function set(k, v) {
    F[k] = v;
    if (k === 'q') { var r = el('own-res'); if (r) { r.innerHTML = ownResults(); return; } F.focus = true; }
    render();
  }
  function saved(d) { data = d; if (!data.skip) data.skip = []; render(); if (typeof renderLibrary === 'function') { /* sheet lines read data live */ } }
  function fail(e) { alert('Didn\'t save: ' + e.message); }
  function quick(gid, f) {
    var g = G.filter(function (x) { return x.id === gid; })[0]; if (!g) return;
    var d = IGDB[g.id], copy = { t: g.t, p: REVIEW[g.p], f: f, k: 'game', g: g.id };
    if (typeof g.igdb === 'number') copy.igdb = g.igdb; else if (d && d.id) copy.igdb = d.id;
    api('/shelf/save', { copy: copy }).then(saved, fail);
  }
  function skip(gid) { api('/shelf/skip', { g: gid, on: true }).then(saved, fail); }
  function unlock() { FamilyAuth.unlock().then(function (ok) { if (ok) load(); }); }

  function edit(id) {
    var c = id ? data.copies.filter(function (x) { return x.id === id; })[0] : { t: '', p: F.p !== 'all' ? F.p : 'switch', f: 'physical', k: F.k === 'hw' ? 'hardware' : 'game' };
    if (!c) return;
    var opt = function (map, cur) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + h(map[k]) + '</option>'; }).join(''); };
    paintSheet(sheetTop(id ? 'Edit copy' : 'Add a copy') + '<div class="sh-body"><form id="shelf-form" class="shelf-form" onsubmit="event.preventDefault();Shelf.save(' + (id ? '\'' + id + '\'' : 'null') + ')">' +
      '<label>Title<input name="t" required maxlength="200" value="' + h(c.t) + '" data-autofocus></label>' +
      '<label>Platform<select name="p">' + opt(PLAT, c.p) + '</select></label>' +
      '<label>Format<select name="f">' + opt({ physical: 'Physical', digital: 'Digital' }, c.f) + '</select></label>' +
      '<label>Kind<select name="k">' + opt({ game: 'Game', hardware: 'Hardware', accessory: 'Accessory' }, c.k) + '</select></label>' +
      '<label>Edition <small>optional</small><input name="ed" maxlength="120" value="' + h(c.ed || '') + '" placeholder="Collector\'s, steelbook, CIB…"></label>' +
      '<label>Note <small>optional</small><input name="n" maxlength="500" value="' + h(c.n || '') + '" placeholder="Guide in the box, needs a new battery…"></label>' +
      '<div class="sh-actions">' + (id ? '<button type="button" class="sh-btn danger" onclick="Shelf.remove(\'' + id + '\')">Remove</button>' : '') +
      '<button type="button" class="sh-btn" onclick="closeSheet()">Cancel</button><button type="submit" class="sh-btn primary">Save</button></div></form></div>');
  }
  function save(id) {
    var f = el('shelf-form'), v = function (n) { return f.elements[n].value.trim(); };
    var old = id ? data.copies.filter(function (x) { return x.id === id; })[0] : {};
    var copy = { t: v('t'), p: v('p'), f: v('f'), k: v('k'), ed: v('ed'), n: v('n') };
    ['id', 'igdb', 'g', 'add', 'src'].forEach(function (k) { if (old && old[k] != null) copy[k] = old[k]; });
    api('/shelf/save', { copy: copy }).then(function (d) { closeSheet(); saved(d); }, fail);
  }
  function remove(id) {
    var c = data.copies.filter(function (x) { return x.id === id; })[0];
    if (!c || !confirm('Remove ' + c.t + ' (' + copyLabel(c) + ') from your shelf?')) return;
    api('/shelf/delete', { id: id }).then(function (d) { closeSheet(); saved(d); }, fail);
  }

  document.addEventListener('familyauth', function (e) { if (!e.detail) data = null; render(); });

  return { render: render, load: load, set: set, edit: edit, save: save, remove: remove, quick: quick, skip: skip,
    unlock: unlock, ownedLine: ownedLine, lookup: lookup, copiesFor: copiesFor, loaded: function () { return !!data; } };
})();
