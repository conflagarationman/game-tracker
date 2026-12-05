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
  var F = { q: '', p: 'all', f: 'all', k: 'game', review: false, hl: 'all' };
  var TR = {};   // copy id -> the tracker game it counts for, rebuilt on every render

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
    TR = tracked();
    box.innerHTML = head() +
      '<div class="own-check"><input type="search" id="own-q" class="search-box" placeholder="Do I own it? Type a title" aria-label="Do I own it? Search your shelf and Steam" autocomplete="off" value="' + h(F.q) + '" oninput="Shelf.set(\'q\', this.value)"><div id="own-res" aria-live="polite">' + ownResults() + '</div></div>' +
      bookcase() +
      '<h3 class="shelf-sub">Every copy <small>digital, hardware, the lot</small></h3>' +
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
    mark();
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
        : '<a class="ec-act" href="https://' + HOST + '/game-tracker/#/shelf">Open</a>') + '</div>';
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


  // ─── The bookcase ────────────────────────────────────
  // Physical games stand on a wooden bookcase, one shelf per platform, each spine drawn like the
  // real thing: DVD-height cases, thin Switch cases, small DS boxes, bare cartridges for the
  // cartridge consoles. Plain CSS shapes and text only (no console logos; they're trademarks).
  // Tap a spine and it slides out into a card with the cover.
  //   CASE[p] = [style, height px, width px]
  // Real sizes in millimetres, [style, height, spine thickness], drawn at MM px per mm so the
  // shelf has true proportions: DVD-style keep cases (GameCube, Wii, PS2, Xbox, 360) 190 x 14,
  // Blu-ray style (PS3/4/5, Xbox One/Series) 170 x 11-14, Switch 170 x 11, PSP UMD 180 x 14,
  // DS/3DS 137 x 14, Vita 135 x 11, PS1 jewel 142 x 10. Cartridges standing on end: NES 120 x 20,
  // SNES 100 x 21, N64 75 x 20, Game Boy 65 x 8, GBA 35 x 8.
  var MM = 1.3;
  var CASE = { gc: ['gc', 190, 14], wii: ['wii', 190, 14], wiiu: ['wiiu', 170, 11], switch: ['sw', 170, 11], switch2: ['sw2', 170, 11],
    ds: ['ds', 137, 14], '3ds': ['ds3', 137, 14], psp: ['psp', 180, 14], vita: ['vita', 135, 11],
    ps1: ['ps1', 142, 10], ps2: ['ps2', 190, 14], ps3: ['ps3', 170, 14], ps4: ['ps4', 170, 11], ps5: ['ps5', 170, 11],
    xbox: ['xb', 190, 14], x360: ['x360', 190, 14], xone: ['xone', 170, 11], xsx: ['xsx', 170, 11],
    nes: ['nes', 120, 20], snes: ['snes', 100, 21], n64: ['n64', 75, 20], gb: ['gb', 65, 8], gbc: ['gbc', 65, 8], gba: ['gba', 35, 8],
    genesis: ['gen', 190, 14], pc: ['pc', 190, 14], mobile: ['pc', 170, 11], other: ['pc', 190, 14] };
  function px(mm) { return Math.round(mm * MM); }
  // The real logo at the top of each spine (icons/platforms, see CREDITS.md there):
  //   [file, rotated (1: a wide wordmark runs down the spine; 2: same, but the file is a square
  //   icon with the wordmark across its middle, so it's drawn square), white (recolored for a dark band)]
  var LOGO = { sw: ['switch', 0, 0], sw2: ['switch2', 0, 0], gc: ['gc', 0, 0], wii: ['wii', 1, 0], ds3: ['3ds', 1, 0],
    psp: ['psp', 2, 1], vita: ['vita', 2, 1], ps1: ['ps1', 0, 1], ps2: ['ps2', 2, 1], ps3: ['ps3', 2, 1], ps4: ['ps4', 2, 1], ps5: ['ps5', 2, 0],
    xb: ['xbox', 0, 0], x360: ['x360', 1, 0], xone: ['xbox', 0, 1], xsx: ['xbox', 0, 1], pc: ['windows', 0, 1], gen: ['sega', 0, 1],
    nes: ['nes', 1, 0], snes: ['snes', 1, 0], n64: ['nintendo', 1, 0], gb: ['nintendo', 1, 0], gbc: ['nintendo', 1, 0], gba: ['nintendo', 1, 0] };
  var BAND = { wiiu: 'Wii U', ds: 'DS' };   // no logo file: plain text
  var CART = { nes: 1, snes: 1, n64: 1, gb: 1, gbc: 1, gba: 1 };
  var PLAYED = { done: 1, ongoing: 1, playing: 1, dropped: 1 };

  function tracked() {
    var m = {};
    if (typeof G === 'undefined' || !data) return m;
    G.forEach(function (g) { copiesFor(g).forEach(function (c) { if (!m[c.id]) m[c.id] = g; }); });
    return m;
  }
  function sortKey(t) { return fold(t).replace(/^(the|a|an) /, ''); }
  function physical() { return data.copies.filter(function (c) { return c.k === 'game' && c.f === 'physical'; }); }
  function bookcase() {
    var mine = physical();
    if (!mine.length) return '';
    var done = mine.filter(function (c) { return TR[c.id] && TR[c.id].s === 'done'; }).length;
    var waiting = mine.filter(function (c) { return !TR[c.id] || !PLAYED[TR[c.id].s]; }).length;
    // One continuous bookcase: platforms stand side by side, a bookend tag between them, and
    // the row wraps onto the next plank like a real shelf (a shelf per platform wasted most of a
    // phone screen on platforms with one or two games).
    var group = function (p) {
      var row = mine.filter(function (c) { return c.p === p; }).sort(function (a, b) { return sortKey(a.t) < sortKey(b.t) ? -1 : 1; });
      if (!row.length) return '';
      // A slim steel bookend, and an engraved brass plate on the shelf lip under the group.
      // A small group gets a little shelf space before its bookend so its plate never runs under the next one.
      var plateW = 14 + (PLAT[p].length + String(row.length).length + 1) * 6;
      var groupW = row.reduce(function (n, c) { return n + px((CASE[c.p] || CASE.other)[2]) + 1; }, 0) + 15;
      var gap = Math.max(0, Math.round(plateW - groupW));
      return '<div class="sp-slot bc-end" role="listitem" aria-label="' + h(PLAT[p]) + ', ' + row.length + '"' + (gap ? ' style="padding-left:' + (gap + 6) + 'px"' : '') + '><span class="bc-bookend"></span>' +
        '<span class="bc-plate">' + h(PLAT[p]) + ' <small>' + row.length + '</small></span></div>' +
        row.map(spine).join('');
    };
    // Cases on the tall shelves, bare cartridges on shorter ones below (as most people keep them).
    var cases = ORDER().filter(function (p) { return !CART[p]; }).map(group).join('');
    var carts = ORDER().filter(function (p) { return CART[p]; }).map(group).join('');
    return '<div class="bc-wrap"><div class="bc-stats">' + mine.length + ' on the shelf · ' + done + ' finished · ' + waiting + ' never played</div>' +
      chips('hl', [['all', 'Everything'], ['wait', 'Never played'], ['done', 'Finished']], 'Highlight') +
      '<div class="bookcase" role="list" aria-label="Your physical games" style="--rh:' + (px(190) + 40) + 'px">' + (cases ? '<div class="bc-row">' + cases + '</div>' : '') +
      (carts ? '<div class="bc-row bc-carts" style="--rh:' + (px(120) + 40) + 'px">' + carts + '</div>' : '') + '</div></div>';
  }
  function spine(c) {
    var cs = CASE[c.p] || CASE.other, g = TR[c.id], st = g ? g.s : '', lg = LOGO[cs[0]];
    var w = px(cs[2]), ht = px(cs[1]);
    var tip = c.t + ' (' + copyLabel(c) + ')' + (g ? ', ' + (st === 'done' ? 'finished' : st) : '');
    // A wide wordmark runs down the spine: the band is taller and the image is turned 90 degrees.
    var band = lg ? '<span class="sp-band' + (lg[1] ? ' rot' : '') + '"><img src="icons/platforms/' + lg[0] + '.svg" alt="" class="sp-logo' + (lg[2] ? ' white' : '') + '"' +
      (lg[1] === 1 ? ' style="width:' + Math.round(w * (CART[c.p] ? 1.5 : 2.6)) + 'px;height:' + Math.max(8, w - 6) + 'px"'
        : lg[1] === 2 ? ' style="width:' + Math.round(w * 2.7) + 'px;height:' + Math.round(w * 2.7) + 'px"' : '') + '></span>'
      : '<span class="sp-band txt">' + h(BAND[cs[0]] || PLAT[c.p] || '') + '</span>';
    // The spine shows a strip of the game's own cover art (small IGDB image), like printed spine art.
    var art = !CART[c.p] && c.cv ? ';--art:url(https://images.igdb.com/igdb/image/upload/t_cover_small_2x/' + c.cv + '.jpg)' : '';
    return '<div class="sp-slot" role="listitem"><button type="button" class="spine c-' + cs[0] + (CART[c.p] ? ' cart' : '') + (art ? ' art' : '') + (c.ed ? ' special' : '') + '"' +
      ' data-id="' + c.id + '" data-st="' + h(st) + '" style="height:' + ht + 'px;width:' + w + 'px;--w:' + w + 'px' + art + '"' +
      ' title="' + h(tip) + '" aria-label="' + h(tip) + '" onclick="Shelf.card(\'' + c.id + '\', this)">' +
      (CART[c.p] ? '<span class="sp-grip"></span><span class="sp-label">' + band + '<span class="sp-t' + (c.t.length > 14 ? ' long' : '') + '">' + h(c.t) + '</span></span>'
        : band + '<span class="sp-t' + (c.t.length > 24 ? ' long' : '') + '">' + h(c.t) + '</span>') +
      (st === 'playing' ? '<i class="sp-rib" aria-hidden="true"></i>' : '') +
      (st === 'done' ? '<i class="sp-star" aria-hidden="true">★</i>' : '') + '</button></div>';
  }
  // Dims spines that don't match the search box or the highlight chips.
  function mark() {
    var w = words(F.q), box = el('shelf'); if (!box) return;
    var list = box.querySelectorAll('.spine');
    for (var i = 0; i < list.length; i++) {
      var b = list[i], c = byCopy(b.getAttribute('data-id')), st = b.getAttribute('data-st');
      var on = !c ? true : w.length ? w.every(function (x) { return fold(c.t).indexOf(x) >= 0; })
        : F.hl === 'wait' ? !PLAYED[st] : F.hl === 'done' ? st === 'done' : true;
      b.classList.toggle('dim', !on); b.classList.toggle('hit', !!w.length && on);
    }
  }
  function byCopy(id) { return data ? data.copies.filter(function (x) { return x.id === id; })[0] : null; }
  function coverUrl(c) {
    if (c.cv) return 'https://images.igdb.com/igdb/image/upload/t_cover_big/' + c.cv + '.jpg';
    var g = TR[c.id];
    return g && typeof getCover === 'function' ? getCover(g) : null;
  }

  // ─── The physical medium (the pulled-out card) ───────
  // A 3D case at real proportions (front with the cover and the platform banner, spine, edge)
  // with the media sliding out of it: a GameCube mini-disc, a 12 cm disc, a UMD, a Switch or DS
  // game card. Cartridge consoles show the cartridge itself, label art and all. Real millimetres
  // again, scaled so the tallest case fits the sheet.
  //   case [width, height, depth] mm; media kind and size mm
  var BOX = { gc: [135, 190, 14], wii: [135, 190, 14], wiiu: [135, 170, 11], ps2: [135, 190, 14], xb: [135, 190, 14], x360: [135, 190, 14],
    ps3: [135, 170, 14], ps4: [135, 170, 11], ps5: [135, 170, 11], xone: [135, 170, 11], xsx: [135, 170, 11], pc: [135, 190, 14],
    sw: [105, 170, 11], sw2: [105, 170, 11], ds: [125, 137, 14], ds3: [125, 137, 14], psp: [104, 180, 14], vita: [105, 135, 11],
    ps1: [142, 125, 10], gen: [135, 190, 14] };
  var MEDIA = { gc: ['disc', 80], wii: ['disc', 120], wiiu: ['disc', 120], ps1: ['disc', 120], ps2: ['disc', 120], ps3: ['disc', 120],
    ps4: ['disc', 120], ps5: ['disc', 120], xb: ['disc', 120], x360: ['disc', 120], xone: ['disc', 120], xsx: ['disc', 120], pc: ['disc', 120],
    psp: ['umd', 65], sw: ['card', 31, 21], sw2: ['card', 31, 21], ds: ['card', 35, 33], ds3: ['card', 35, 33], vita: ['card', 22, 15], gen: ['disc', 120] };
  // Cartridge fronts [width, height, depth] mm
  var CARTF = { nes: [133, 120, 20], snes: [136, 100, 21], n64: [116, 75, 20], gb: [57, 65, 8], gbc: [57, 65, 8], gba: [57, 35, 8] };
  function medium(c, url) {
    var st = (CASE[c.p] || CASE.other)[0], lg = LOGO[st];
    var art = url ? ';--art:url(' + h(url) + ')' : '';
    var logo = lg ? '<img src="icons/platforms/' + lg[0] + '.svg" alt="" class="md-logo' + (lg[2] ? ' white' : '') + '">' : '<b>' + h(PLAT[c.p] || '') + '</b>';
    if (CARTF[c.p]) {
      var f = CARTF[c.p], k = Math.min(1.75, 210 / f[0], 200 / f[1]);
      return '<div class="md-stage cartstage"><div class="md-cart c-' + st + '" style="--W:' + Math.round(f[0] * k) + 'px;--H:' + Math.round(f[1] * k) + 'px;--D:' + Math.round(f[2] * k) + 'px' + art + '">' +
        '<div class="mc-front"><span class="mc-grip"></span><span class="mc-label' + (url ? '' : ' none') + '">' + (url ? '' : '<b>' + h(c.t) + '</b>') +
        '<span class="mc-strip">' + logo + '</span></span></div><div class="mc-side"></div><div class="mc-top"></div></div></div>';
    }
    var b = BOX[st] || BOX.gc, k2 = 230 / 190, W = Math.round(b[0] * k2), H = Math.round(b[1] * k2), D = Math.max(10, Math.round(b[2] * k2));
    var m = MEDIA[st] || ['disc', 120], mediaHtml;
    if (m[0] === 'disc') { var d = Math.round(m[1] * k2); mediaHtml = '<div class="md-disc' + (m[1] < 100 ? ' mini' : '') + '" style="--d:' + d + 'px' + art + '" onclick="this.classList.toggle(\'spin\')" title="Tap to spin"></div>'; }
    else if (m[0] === 'umd') mediaHtml = '<div class="md-umd" style="--d:' + Math.round(m[1] * k2) + 'px' + art + '"><i></i></div>';
    else { var kc = 3; mediaHtml = '<div class="md-gcard c-' + st + '" style="--cw:' + Math.round(m[1] * kc) + 'px;--ch:' + Math.round(m[2] * kc) + 'px' + art + '"><i></i></div>'; }
    return '<div class="md-stage" style="--W:' + W + 'px;--H:' + H + 'px;--D:' + D + 'px">' + mediaHtml +
      '<div class="md-case c-' + st + '" style="--W:' + W + 'px;--H:' + H + 'px;--D:' + D + 'px' + art + '">' +
        '<div class="mf-front' + (url ? '' : ' none') + '"><span class="mf-banner">' + logo + '</span>' + (url ? '' : '<b>' + h(c.t) + '</b>') + '</div>' +
        '<div class="mf-spine"><span class="mf-sband">' + logo + '</span><span class="mf-st">' + h(c.t) + '</span></div>' +
        '<div class="mf-edge"></div><div class="mf-top"></div></div></div>';
  }

  // The pulled-out card: cover, what the copy is, and how it's going in the tracker.
  function card(id, btn) {
    var c = byCopy(id); if (!c) return;
    if (btn) { btn.classList.add('out'); setTimeout(function () { btn.classList.remove('out'); }, 900); }
    var g = TR[c.id], url = coverUrl(c);
    var stl = { playing: '▶ Playing now', queue: 'Up next', soon: 'Someday', ongoing: 'Ongoing', done: '✓ Finished', dropped: 'Dropped' };
    var facts = [['Copy', h(copyLabel(c))], ['Edition', h(c.ed || '')], ['Note', h(c.n || '')],
      ['Tracker', g ? h(stl[g.s] || g.s) + (g.s === 'done' && g.r ? ' · ' + g.r + '/10' : '') : 'Not tracked'],
      ['On the shelf since', h(c.add || '')]].filter(function (f) { return f[1]; });
    setTimeout(function () {
      paintSheet(sheetTop(h(PLAT[c.p] || c.p) + ' · ' + c.f) +
        '<div class="bc-card">' + (c.k === 'game' && c.f === 'physical' ? medium(c, url)
          : url ? '<img class="bc-cover" src="' + h(url) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
          : '<div class="bc-cover none c-' + (CASE[c.p] || CASE.other)[0] + '"><span>' + h(c.t) + '</span></div>') +
        '<div class="sh-body"><div class="sh-title">' + h(c.t) + '</div><dl class="gs-facts">' +
        facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + f[1] + '</dd>'; }).join('') + '</dl>' +
        '<div class="sh-actions">' + (g && typeof openGame === 'function' ? '<button type="button" class="sh-btn up" onclick="openGame(' + g.id + ')">Open in tracker</button>' : '') +
        '<button type="button" class="sh-btn" onclick="Shelf.edit(\'' + c.id + '\')">✎ Edit copy</button>' +
        '<button type="button" class="sh-btn" data-autofocus onclick="closeSheet()">Close</button></div></div></div>');
    }, btn ? 180 : 0);
  }

  // ─── Actions ─────────────────────────────────────────
  function set(k, v) {
    F[k] = v;
    if (k === 'hl') { render(); return; }
    if (k === 'q') { var r = el('own-res'); if (r) { r.innerHTML = ownResults(); mark(); return; } F.focus = true; }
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
    ['id', 'igdb', 'g', 'add', 'src', 'cv'].forEach(function (k) { if (old && old[k] != null) copy[k] = old[k]; });
    api('/shelf/save', { copy: copy }).then(function (d) { closeSheet(); saved(d); }, fail);
  }
  function remove(id) {
    var c = data.copies.filter(function (x) { return x.id === id; })[0];
    if (!c || !confirm('Remove ' + c.t + ' (' + copyLabel(c) + ') from your shelf?')) return;
    api('/shelf/delete', { id: id }).then(function (d) { closeSheet(); saved(d); }, fail);
  }

  document.addEventListener('familyauth', function (e) { if (!e.detail) data = null; render(); });

  return { render: render, load: load, set: set, edit: edit, save: save, remove: remove, quick: quick, skip: skip,
    unlock: unlock, card: card, ownedLine: ownedLine, lookup: lookup, copiesFor: copiesFor, loaded: function () { return !!data; } };
})();
