// The stage for Super Mario Bros. 3 on the second screen: the level or the world map, painted from what the running
// game has in memory (smb3.js): its tiles, its colours, and where everything on the screen stands. The shapes are drawn
// here, unless this device has an art pack made from his own copy: then a tile looks the way the cartridge draws it.
// Nothing from the game is in this file or anywhere on the site.
(function (root) {
  // The 64 colours the console's picture chip can show.
  const RGB = '6c6c6c 00268e 0000a8 400094 700070 780040 700000 621600 442400 343400 005000 004444 004060 000000 000000 000000 bababa 205cdc 3838ff 8020f0 c000c0 d01474 d02020 ac4014 7c5400 586400 008800 007468 00749c 202020 000000 000000 ffffff 4ca0ff 8888ff c06cff ff50ff ff64b8 ff7878 ff9638 dbab00 a2ca20 4adc4a 2ccca4 1cc2ea 585858 000000 000000 ffffff b0d4ff c4c4ff e8b8ff ffb0ff ffb8e8 ffc4c4 ffd4a8 ffe890 f0f4a4 c0ffc0 acf4f0 a0e8ff c2c2c2 202020 000000'.split(' ').map(h => parseInt(h, 16));
  const css = (v) => '#' + (RGB[v & 63] || 0).toString(16).padStart(6, '0');
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  // The pack: chr, the cartridge's picture memory a byte a pixel; lay, which four pictures make up each tile, four rows
  // of 256 for each set of tiles; ic, small pictures of 16 by 16 in a row, in this order.
  const ICONS = ['one', 'mushroom', 'flower', 'leaf', 'star', 'bro', 'plant', 'tank', 'navy', 'airship', 'white', 'treasure', 'nspade', 'me', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10', 'b11', 'b12', 'b13', 'icoin', 'switch', 'vine', 'note'];
  let pack = null, wearing = '';
  const SIZE = { chr: [256, 512], lay: [256, 76], ic: [ICONS.length * 16, 16] };
  async function wear(art, done) {
    const key = ['chr', 'lay', 'ic'].map(k => art[k] ? art[k][2].length + art[k][2].slice(-40) : '').join(); if (key === wearing) return; wearing = key; pack = null;
    if (!art.chr || !art.lay) return done && done();
    const read = async (k) => { const i = Object.assign(new Image(), { src: art[k][2] }); await i.decode(); if (i.width !== SIZE[k][0] || i.height !== SIZE[k][1]) throw new Error('not the size it has to be'); const c = canvas(i.width, i.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); return [c, k === 'ic' ? null : x.getImageData(0, 0, c.width, c.height).data.filter((_, n) => n % 4 === 0)]; };
    try { const [[, chr], [, lay], ic] = await Promise.all([read('chr'), read('lay'), art.ic ? read('ic') : [null]]); if (key === wearing) { pack = { chr, lay, ic: ic[0], key }; if (done) done(); } } catch (e) {}
  }

  // One 8 by 8 picture out of the pack into a picture of our own.
  function stamp(out, w, X, Y, n, colours, clear, flipX, flipY) {
    for (let y = 0; y < 8; y++) { const a = pack.chr[n * 16 + y], b = pack.chr[n * 16 + 8 + y];
      for (let x = 0; x < 8; x++) { const s = 7 - x, c = a >> s & 1 | (b >> s & 1) << 1; if (!c && clear) continue; const px = X + (flipX ? 7 - x : x), py = Y + (flipY ? 7 - y : y); if (px < 0 || py < 0 || px >= w || (py * w + px) * 4 >= out.length) continue; const v = RGB[colours[c] & 63], o = (py * w + px) * 4; out[o] = v >> 16; out[o + 1] = v >> 8 & 255; out[o + 2] = v & 255; out[o + 3] = 255; } }
  }
  const atlases = new Map();
  function atlas(ts, gfx) {   // all 256 tiles of a set, in the colours of the moment
    const key = [pack.key, ts, gfx.bank.slice(0, 2), gfx.pal.slice(0, 16)].join(); if (atlases.has(key)) return atlases.get(key);
    const c = canvas(256, 256), x = c.getContext('2d'), d = x.createImageData(256, 256);
    for (let v = 0; v < 256; v++) { const q = v >> 6, col = [gfx.pal[0], ...gfx.pal.slice(q * 4 + 1, q * 4 + 4)]; for (let k = 0; k < 4; k++) { const p = pack.lay[(ts * 4 + k) * 256 + v]; stamp(d.data, 256, (v & 15) * 16 + (k >> 1) * 8, (v >> 4) * 16 + (k & 1) * 8, gfx.bank[p >> 7] * 64 + (p & 127), col); } }
    x.putImageData(d, 0, 0); if (atlases.size > 5) atlases.delete(atlases.keys().next().value); atlases.set(key, c); return c;
  }
  // What stands on the top screen right now, as a picture of 256 by 192: everything that moves is in the game's own list of 64.
  function cast(gfx) {
    const c = canvas(256, 192), x = c.getContext('2d'), d = x.createImageData(256, 192), o = gfx.oam;
    for (let i = 63; i >= 0; i--) { const [y, t, a, X] = o.slice(i * 4, i * 4 + 4); if (y == null || t == null || y >= 0xC0) continue; const col = gfx.pal.slice(16 + (a & 3) * 4, 20 + (a & 3) * 4);
      for (let h = 0; h < 2; h++) { const n = (t & 0xFE) + (a & 0x80 ? 1 - h : h); stamp(d.data, 256, X, y + 1 + h * 8, t & 1 ? gfx.bank[2 + (n >> 6)] * 64 + (n & 63) : gfx.bank[n >> 7] * 64 + (n & 127), col, true, a & 0x40, a & 0x80); } }
    x.putImageData(d, 0, 0); return c;
  }

  // Our own tiles, in the colours the game has in use: c[1] is its line colour, c[2] the light one, c[3] the main one.
  function own(x, X, Y, k, c, near) {
    const box = (col, a, b, w, h) => { x.fillStyle = col; x.fillRect(X + a, Y + b, w, h); };
    if (k === 'ground') { box(c[3], 0, 0, 16, 16); x.fillStyle = c[1]; for (let i = 0; i < 16; i++) for (const j of [i, i + 8]) if (j < 16) x.fillRect(X + 15 - i, Y + j, 1, 2);
      if (!near.up) { box(c[2], 0, 0, 16, 5); box(c[1], 0, 0, 16, 1); box(c[1], 0, 5, 16, 1); } if (!near.left) box(c[1], 0, 0, 1, 16); if (!near.right) box(c[1], 15, 0, 1, 16); if (!near.down) box(c[1], 0, 15, 16, 1); }
    else if (k === 'ledge') { box(c[1], 0, 0, 16, 8); box(c[2], near.left ? 0 : 1, 1, 16 - (near.left ? 0 : 1) - (near.right ? 0 : 1), 3); box(c[3], near.left ? 0 : 1, 4, 16 - (near.left ? 0 : 1) - (near.right ? 0 : 1), 3); }
    else if (k === 'brick') { box(c[1], 0, 0, 16, 16); for (const [a, b, w] of [[0, 0, 7], [8, 0, 7], [0, 8, 3], [4, 8, 7], [12, 8, 4]]) { box(c[3], a, b, w, 7); box(c[2], a, b, w, 1); } }
    else if (k === 'pipe') { const first = near.pair !== 1, w = near.up ? 0 : 6; box(c[3], 0, 0, 16, 16); if (first) { box(c[1], near.up ? 2 : 0, 0, 1, 16); if (near.up) x.clearRect(X, Y, 2, 16); box(c[2], 5, 0, 3, 16); box(c[1], 13, 0, 1, 16); } else { box(c[1], near.up ? 13 : 15, 0, 1, 16); if (near.up) x.clearRect(X + 14, Y, 2, 16); box(c[1], 9, 0, 3, 16); } if (w) { box(c[1], 0, 0, 16, 1); box(c[1], 0, 13, 16, 2); } }
    else if (k === 'coin') { x.fillStyle = c[1]; x.fillRect(X + 5, Y + 1, 6, 14); x.fillRect(X + 4, Y + 3, 8, 10); box(c[2], 6, 2, 4, 12); box(c[2], 5, 4, 6, 8); box(c[1], 8, 4, 1, 8); }
    else if (k === 'q') { box(c[1], 0, 0, 16, 16); box(c[3], 1, 1, 14, 14); box(c[2], 1, 1, 14, 1); box(c[2], 1, 1, 1, 14); for (const [a, b, w, h] of [[5, 3, 6, 2], [4, 4, 2, 3], [10, 4, 2, 4], [8, 7, 3, 2], [7, 8, 2, 2], [7, 11, 2, 2]]) { box(c[1], a + 1, b + 1, w, h); } for (const [a, b, w, h] of [[5, 3, 6, 2], [4, 4, 2, 3], [10, 4, 2, 4], [8, 7, 3, 2], [7, 8, 2, 2], [7, 11, 2, 2]]) box(c[2], a, b, w, h); }
    else if (k === 'box') { box(c[1], 0, 0, 16, 16); box(c[2], 1, 1, 14, 14); box(c[3], 3, 3, 12, 12); }
    else if (k === 'door') { box(c[1], 1, near.up ? 0 : 2, 14, 16); box(c[2], 2, near.up ? 0 : 3, 1, 13); }
    else if (/^\d+$/.test(k)) { const arm = [[0, 0, 8, 1], [8, 0, 8, 1], [0, 0, 8, 0], [0, 8, 8, 0]].filter((_, i) => k >> i & 1);   // a piece of road: arms to the left, right, up, down
      for (const [col, g] of [['#000', 1], [css(0x36), 0]]) { box(col, 5 - g, 5 - g, 6 + 2 * g, 6 + 2 * g); for (const [p, q, len, flat] of arm) flat ? box(col, p, 5 - g, len, 6 + 2 * g) : box(col, 5 - g, q, 6 + 2 * g, len); } }
  }

  // The whole level or world as one picture, a pixel for each of the game's. Only what changed since the last look is drawn again.
  const sheets = new Map();
  function sheet(id, W, H, at, ts, gfx, kind) {
    const look = [id, pack ? pack.key : '', ts, pack ? gfx.bank.slice(0, 2) : '', gfx.pal.slice(0, 16), W, H].join(); let s = sheets.get(look);   // coins turn: one sheet for each of the four pictures they go through
    if (s) sheets.delete(look); else s = { c: canvas(W * 16, H * 16), was: new Int16Array(W * H).fill(-1) }; sheets.set(look, s);
    const x = s.c.getContext('2d'), tiles = pack && atlas(ts, gfx), fresh = [];
    for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) { const v = at(X, y); if (s.was[y * W + X] !== v) { s.was[y * W + X] = v; fresh.push([X, y, v]); } }
    for (const [X, y, v] of fresh) if (tiles) x.drawImage(tiles, (v & 15) * 16, (v >> 4) * 16, 16, 16, X * 16, y * 16, 16, 16);
    if (!tiles) for (const [a, b] of fresh.length > W * H / 3 ? Array.from({ length: W * H }, (_, i) => [i % W, Math.floor(i / W)]) : fresh.flatMap(([a, b]) => [[a, b], [a - 1, b], [a + 1, b], [a, b - 1], [a, b + 1]])) {
      if (a < 0 || b < 0 || a >= W || b >= H) continue; const v = at(a, b), k = kind(a, b), q = v >> 6, is = (i, j) => i >= 0 && j >= 0 && i < W && j < H && kind(i, j) === k;
      x.clearRect(a * 16, b * 16, 16, 16); if (!k || k === '0') continue; let run = 0; while (k === 'pipe' && is(a - run - 1, b)) run++;
      own(x, a * 16, b * 16, k, gfx.pal.slice(q * 4, q * 4 + 4).map(css), { up: is(a, b - 1) || k === 'ground' && !b, down: is(a, b + 1) || b === H - 1, left: is(a - 1, b) || !a, right: is(a + 1, b) || a === W - 1, pair: run % 2 }); }
    s.air = css(gfx.pal[0]); if (sheets.size > 5) sheets.delete(sheets.keys().next().value); return s;
  }

  // Small pictures: out of the pack, or our own drawings (PIC in smb3.js).
  const STYLE = '.red{fill:#e0333a}.green{fill:#2fae3c}.gold{fill:#fbb01f}.w{fill:#fff}.ink{fill:#000}.skin{fill:#fcd8a8}.leaf{fill:#e08a2a}.blue{fill:#3f7fe0}.wood{fill:#b06a34}.grey{fill:#a9b4c0}.stone{fill:#efe8d8}.sand{fill:#fbb562}.sand2{fill:#c9843a}.rock{fill:#d98a4e}.line,.vine{fill:none;stroke:#000;stroke-width:.13}.vine{stroke:#2fae3c;stroke-width:.2}.red,.green,.gold,.w,.skin,.leaf,.blue,.wood,.grey,.stone,.sand,.rock{stroke:#000;stroke-width:.1;stroke-linejoin:round}';
  const drawn = {}, SAME = { nspade: 'spade', treasure: 'ship', navy: 'ship', airship: 'ship', white: 'house' };
  function picture(k) {   // [picture, x, size]
    const n = ICONS.indexOf(k); if (pack && pack.ic && n >= 0) return [pack.ic, n * 16, 16];
    const pic = root.GTSmb3.PIC[SAME[k] || k]; if (!pic) return null;
    if (!drawn[k]) { const i = drawn[k] = new Image(); i.onload = () => { i.ready = true; }; i.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="-1 -1 2 2"><style>${STYLE}</style>${pic}</svg>`); }
    return drawn[k].ready ? [drawn[k], 0, 96] : null;
  }
  const outlines = new Map();
  function icon(x, k, cx, cy, size, edge = '#fff') {   // in device pixels, with a rim round its shape so it stands off the scenery
    const p = picture(k); if (!p) return; const r = Math.max(2, Math.round(size / 16)), key = [k, size, edge, p[2], pack && pack.key].join();
    let c = outlines.get(key);
    if (!c) { const one = canvas(size + r * 4, size + r * 4), o = one.getContext('2d'); o.imageSmoothingEnabled = p[2] !== 16; o.drawImage(p[0], p[1], 0, p[2], p[2], r * 2, r * 2, size, size);
      const rim = canvas(one.width, one.height), q = rim.getContext('2d'); q.drawImage(one, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = edge; q.fillRect(0, 0, rim.width, rim.height);
      c = canvas(one.width, one.height); const z = c.getContext('2d'); for (let i = 0; i < 16; i++) z.drawImage(rim, Math.round(Math.cos(i * Math.PI / 8) * r), Math.round(Math.sin(i * Math.PI / 8) * r)); z.drawImage(one, 0, 0); outlines.set(key, c); if (outlines.size > 90) outlines.delete(outlines.keys().next().value); }
    x.drawImage(c, Math.round(cx - c.width / 2), Math.round(cy - c.height / 2));
  }
  function arrow(x, cx, cy, u, down, fill) {   // a sign in big pixels: u device pixels each
    const rows = ['..###..', '..###..', '..###..', '#######', '.#####.', '..###..', '...#...'], at = (i, j) => [Math.round(cx - 3.5 * u) + i * u, Math.round(cy - 3.5 * u) + (down ? j : 6 - j) * u];
    for (const [col, g] of [['#000', u], [fill, 0]]) { x.fillStyle = col; rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') { const [a, b] = at(i, j); x.fillRect(a - g, b - g, u + g * 2, u + g * 2); } })); }
  }

  const BIG = 2, PINK = '#ff2f92', isSmall = (p) => /^(coin|pcoin|bcoin|q)$/.test(p.k);
  const cam = { key: '', x: 0, y: 0, tx: 0, ty: 0, fx: 0, fy: 0, hy: 0, t: 0 };
  let job = null, frame = 0;
  const still = () => root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function fitTo(c, h) { const d = root.devicePixelRatio || 1, w = Math.round(c.parentElement.clientWidth * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.style.height = `${h / d}px`; return c.getContext('2d'); }

  function level(el, s) {
    const near = el.querySelector('[data-s3="near"]'), a = s.area; if (!near || !a || !a.tiles) return null; const d = root.devicePixelRatio || 1, wide = near.parentElement.clientWidth * d, k = Math.max(1, Math.round(wide / 412)), T = 16 * k, W = a.W * 16, H = a.H * 16;
    const film = el.querySelector('[data-s3="all"]'), all = a.up || W * k <= wide ? null : film; film.hidden = !all;   // a shaft is shown beside the stage instead, a small room is all there already
    const from = near.getBoundingClientRect().top + scrollY, room = innerHeight - Math.min(150, from) - (all ? 46 : 0) - 86;   // the strip and a line of help stay in sight
    const high = Math.max(9, Math.min(27, Math.floor(room * d / T + .15), Math.round(innerHeight * .52 * d / T))) * T;   // in whole tiles
    const at = a.up ? (x, y) => a.tiles[y * 16 + x] : (x, y) => a.tiles[(x >> 4) * 0x1B0 + y * 16 + (x & 15)], pic = sheet('level', a.W, a.H, at, a.ts, s.gfx, (x, y) => root.GTSmb3.kindOf(at(x, y), a.ts, a.attr));
    const x = fitTo(near, high), vw = near.width / k, vh = high / k, span = a.up ? 256 : Math.min(vw, W), left = a.up ? Math.max(0, Math.round((near.width * .27 - 128 * k) / k)) : Math.max(0, (vw - W) / 2), roof = a.up ? 0 : Math.max(0, Math.min((a.top - 1) * 16, H - vh));
    // The camera: level with him along the way, and still while he only jumps.
    const hx = s.x * 16 + 8, hy = s.y * 16 + 16, clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v)), tx = a.up ? 0 : clamp(hx - vw * .42, 0, W - vw); let ty = cam.key === s.key ? cam.ty : hy - vh * .62;
    const fall = cam.key === s.key ? hy - cam.hy : 0; if (fall > 40) ty = hy - vh * .35;   // on the way down: what's under him
    if (hy < ty + vh * .3) ty = hy - vh * .3; if (hy > ty + vh * .8) ty = hy - vh * .8; const court = s.at === 'k' && a.ts === 2, gy = s.gfx.cam[1]; if (gy >= 0 && gy <= H) ty = clamp(ty, Math.min(gy, gy + 192 - vh), Math.max(gy, gy + 192 - vh));   // as high or low as the top screen, which shows 192 lines
    ty = clamp(court ? H : ty, a.up ? 0 : Math.max(0, Math.min(roof, Math.max(gy, hy - vh * .3))), H - vh);   // the king's room keeps still; the empty sky over a level only shows when he flies there
    const far = court || cam.key !== s.key || Math.hypot(tx - cam.x, ty - cam.y) > 400 || still();
    // It starts as far along as it takes to have him in the picture, never past where it's going.
    const on = (was, to, lo, hi) => clamp(clamp(was, lo, hi), Math.min(was, to), Math.max(was, to));
    Object.assign(cam, { key: s.key, hy, tx, ty, fx: far ? tx : on(cam.x, tx, hx - vw * .9, hx - vw * .1), fy: far ? ty : on(cam.y, ty, hy - vh * .85, hy - vh * .15), t: performance.now() });
    const moving = pack && s.gfx.oam && s.gfx.oam[0] != null ? cast(s.gfx) : null, [ox, oy] = s.gfx.cam;
    const strip = all && (() => { const rows = a.H * 16 - roof, sx = Math.min(near.width / W, 46 * d / rows), y = fitTo(all, Math.round(rows * sx)); y.imageSmoothingQuality = 'high'; return { y, sx, w: Math.round(W * sx), x0: Math.round((near.width - W * sx) / 2), rows }; })();
    const shaft = a.up && H > vh ? (() => { const room = near.width - (left + 256) * k - 16 * d, n = Math.max(1, Math.min(3, Math.floor(Math.sqrt(room * .9 / (256 * high / H))))), sc = n * high / H; return { n, sc, w: 256 * sc, x0: (left + 256) * k + 8 * d + (room - n * 256 * sc - (n - 1) * 6 * d) / 2, gap: 6 * d }; })() : null;
    const dot = (y, X, Y, r, fill) => { y.beginPath(); y.arc(X, Y, r, 0, 7); y.fillStyle = fill; y.fill(); y.lineWidth = Math.max(1, d * .9); y.strokeStyle = fill === PINK || fill === '#e0131c' ? '#fff' : '#000'; y.stroke(); }, tint = (p) => p.k === 'one' ? '#35d04a' : p.hid ? PINK : '#fff';
    return () => {
      const cx = Math.round(cam.x * k) / k, cy = Math.round(cam.y * k) / k, px = (v) => Math.round((v - cx + left) * k), py = (v) => Math.round((v - cy) * k);
      x.imageSmoothingEnabled = false; x.fillStyle = a.up ? '#000' : pic.air; x.fillRect(0, 0, near.width, high); if (a.up) { x.fillStyle = pic.air; x.fillRect(left * k, 0, 256 * k, high); }
      const show = (img, X, Y) => x.drawImage(img, px(X), py(Y), img.width * k, img.height * k);
      x.save(); x.beginPath(); x.rect(left * k, 0, span * k, high); x.clip(); show(pic.c, 0, 0); if (moving) show(moving, ox, oy);
      const inside = a.marks.filter(p => p.x * 16 > cx - 32 && p.x * 16 < cx + vw + 32 && p.y * 16 > cy - 32 && p.y * 16 < cy + vh + 48);
      for (const p of inside) { const X = px(p.x * 16), Y = py(p.y * 16);
        if (p.k === 'pcoin' && !s.on) { x.setLineDash([k * 2, k * 2]); x.lineWidth = k; x.strokeStyle = '#fff'; x.strokeRect(X + k * 4, Y + k * 2, k * 8, k * 12); x.setLineDash([]); }
        else if (p.k === 'pcoin') { if (!pack) icon(x, 'icoin', X + T / 2, Y + T / 2, T * .8); }
        else if (p.k === 'bcoin') icon(x, 'icoin', X + T / 2, Y + T / 2, 12 * k);
        else if (p.hid && !isSmall(p) && p.k !== 'way' && p.k !== 'big') { x.lineWidth = k * 2; x.strokeStyle = PINK; x.strokeRect(X - k, Y - k, T + 2 * k, T + 2 * k); } }
      // A row of the same thing gets one picture, over its middle.
      const row = (p, d) => { let n = 0; while (a.marks.some(q => q.k === p.k && q.y === p.y && q.x === p.x + d * (n + 1))) n++; return n; };
      for (const p of inside) { if (isSmall(p)) continue; const before = p.k === 'note' ? row(p, -1) : 0, after = p.k === 'note' ? row(p, 1) : 0; if (before - after > 1 || after - before > 0) continue; const X = px(p.x * 16) + T / 2, Y = py(p.y * 16);
        if (p.k === 'way' || p.k === 'big') { const roofed = !/door/.test(p.how) && root.GTSmb3.kindOf(at(Math.floor(p.x), Math.max(0, p.y - 1)), a.ts, a.attr) === 'pipe'; arrow(x, X, roofed ? Y + T * 1.9 : Y - T * .9, Math.round(k * 1.5), !roofed, p.k === 'big' ? '#fbb01f' : '#35d04a'); if (p.k === 'big') icon(x, 'big', X, Y - T * 2.4, T * 1.25); continue; }
        icon(x, p.k === 'ten' ? 'icoin' : p.k, X, p.k === 'icoin' ? Y + T / 2 : Y - T * .95, T * (p.k === 'icoin' ? 1 : BIG)); if (p.k === 'ten') tag(x, X + T * .7, Y - T * .3, '×10', d); }
      const mx = px(hx), my = py(s.y * 16 + (s.small ? 16 : 0)); if (!moving) icon(x, 'me', mx, my + T * (s.small ? .5 : 1), T * 1.5); arrow(x, mx, my - T * .75, Math.max(1, Math.round(k * .9)), true, '#ff3b30'); x.restore();
      if (strip) { const { y, sx, w, x0 } = strip; y.fillStyle = pic.air; y.fillRect(0, 0, all.width, all.height); y.drawImage(pic.c, 0, roof, W, strip.rows, x0, 0, w, all.height);
        const fx = x0 + cx * sx, fy = (cy - roof) * sx, fw = Math.min(vw, W) * sx, fh = Math.min(vh * sx, all.height); y.fillStyle = '#0006'; y.beginPath(); y.rect(0, 0, all.width, all.height); y.rect(fx + fw, fy, -fw, fh); y.fill(); 
        for (const p of a.marks) if (!isSmall(p) && p.k !== 'way' && p.k !== 'icoin') dot(y, x0 + (p.x * 16 + 8) * sx, Math.max(3 * d, Math.min(all.height - 3 * d, (p.y * 16 + 8 - roof) * sx)), 2.6 * d, tint(p));
        y.lineWidth = Math.round(1.6 * d); y.strokeStyle = '#fff'; y.strokeRect(fx + d, fy + d, fw - 2 * d, fh - 2 * d); dot(y, x0 + hx * sx, Math.max(3.5 * d, Math.min(all.height - 3.5 * d, (hy - roof) * sx)), 3.4 * d, '#e0131c'); }
      if (shaft) { const { n, sc, w, x0, gap } = shaft; x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
        for (let i = 0; i < n; i++) { const X = Math.round(x0 + i * (w + gap)), from = i * H / n, to = from + H / n, on = (Y) => (Y - from) * sc; x.save(); x.beginPath(); x.rect(X, 0, w, high); x.clip(); x.fillStyle = pic.air; x.fillRect(X, 0, w, high); x.drawImage(pic.c, 0, from, 256, H / n, X, 0, w, high);
          x.fillStyle = '#0006'; x.beginPath(); x.rect(X, 0, w, high); const a0 = Math.max(from, cy), b0 = Math.min(to, cy + vh); if (b0 > a0) x.rect(X + w, on(a0), -w, (b0 - a0) * sc); x.fill();
          for (const p of a.marks) if (!isSmall(p) && p.k !== 'way' && p.k !== 'icoin' && p.y * 16 >= from && p.y * 16 < to) dot(x, X + (p.x * 16 + 8) * sc, on(p.y * 16 + 8), 3 * d, tint(p));
          if (b0 > a0) { x.lineWidth = Math.round(1.6 * d); x.strokeStyle = '#fff'; x.strokeRect(X + d, on(a0) + d, w - 2 * d, (b0 - a0) * sc - 2 * d); } if (hy >= from && hy < to) dot(x, X + hx * sc, on(hy), 4 * d, '#e0131c'); x.restore(); x.lineWidth = Math.round(d); x.strokeStyle = '#9a9ab4'; x.strokeRect(X - d, -d, w + 2 * d, high + 2 * d); } }
    };
  }
  function tag(x, X, Y, text, d, align = 'center') { x.font = `${Math.round(11 * d)}px "Press Start 2P",monospace`; const b = Math.round(2 * d), w = Math.round(x.measureText(text).width + 12 * d), h = Math.round(24 * d), L = Math.round(align === 'left' ? X : align === 'right' ? X - w : X - w / 2), t = Math.round(Y - h / 2); x.fillStyle = '#000'; x.fillRect(L, t, w, h); x.fillStyle = '#ffcf4a'; x.fillRect(L + b, t + b, w - 2 * b, h - 2 * b); x.fillStyle = '#000'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, L + w / 2, Y + d); }

  const WALK = { 2: 'airship', 3: 'bro', 4: 'bro', 5: 'bro', 6: 'bro', 7: 'plant', 9: 'nspade', 10: 'white', 11: 'treasure', 13: 'navy', 14: 'tank', 15: 'airship' };
  function world(el, s) {
    const c = el.querySelector('[data-s3="world"]'), b = s.board; if (!c || !b || !b.gfx) return null;
    const d = root.devicePixelRatio || 1, wide = c.parentElement.clientWidth * d, dark = s.world === 7, last = Math.max(...b.spots.map(p => p.c)) + 2, blank = (X) => b.t.every(row => row[X] === b.t[0][X]);
    let lo = dark ? (s.c >> 4) * 16 : 0, n = dark || last <= 16 ? 16 : Math.min(64, last + 1); if (n === 16 && blank(lo) && blank(lo + 15)) { lo++; n = 14; }   // a world of one screen has an empty edge
    const top = c.getBoundingClientRect().top + scrollY, k = Math.max(1, Math.min(Math.floor(wide / 236), Math.floor((innerHeight - Math.min(150, top) - 60) * d / 154))), T = 16 * k, pad = 5 * k, hem = Math.round(12 * d) - 3 * k, x = fitTo(c, 9 * T + 2 * pad + hem), y0 = pad + hem, vw = Math.min(n * 16, c.width / k), left = Math.max(0, (c.width / k - n * 16) / 2);
    const at = (X, y) => b.t[y][X], way = (X, y) => X >= 0 && X < 64 && y >= 0 && y < 9 ? root.GTSmb3.mapKind(at(X, y)) : null, kind = (X, y) => { const k = way(X, y); return String(k === 'road' ? 3 : k === 'roadup' ? 12 : (way(X - 1, y) === 'road') + 2 * (way(X + 1, y) === 'road') + 4 * (way(X, y - 1) === 'roadup') + 8 * (way(X, y + 1) === 'roadup')); }, pic = sheet('world', 64, 9, at, 0, b.gfx, kind), hx = s.c * 16 + 8;
    const tx = Math.max(lo * 16, Math.min(Math.max(lo * 16, (lo + n) * 16 - vw), hx - vw * .45)), key = `w${s.world}${dark ? lo : ''}`, far = cam.key !== key || still(); Object.assign(cam, { key, tx, ty: 0, fx: far ? tx : cam.x, fy: 0, t: performance.now() });
    const stars = new Set((c.dataset.goals || '').split(' '));
    return () => {
      const cx = Math.round(cam.x * k) / k, px = (v) => Math.round((v - cx + left) * k), py = (v) => y0 + v * k; x.imageSmoothingEnabled = false; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
      if (left > 3) { x.fillStyle = css(0x36); x.fillRect(left * k - 4 * k, y0 - 4 * k, vw * k + 8 * k, 9 * T + 8 * k); x.fillStyle = '#000'; x.fillRect(left * k - 2 * k, y0 - 2 * k, vw * k + 4 * k, 9 * T + 4 * k); }   // the game's own frame
      x.save(); x.beginPath(); x.rect(left * k, 0, vw * k, c.height); x.clip(); x.fillStyle = pack ? '#000' : css(b.gfx.pal[11] || 0x37); x.fillRect(px(lo * 16), y0, n * T, 9 * T); x.drawImage(pic.c, lo * 16, 0, n * 16, 144, px(lo * 16), y0, n * T, 9 * T);
      if (!pack) for (const p of b.spots) { const X = px(p.c * 16 + 8), Y = py(p.r * 16 + 8), art = root.GTSmb3.SPOT[p.l]; if (p.done) { if (!/[-|]/.test(p.l)) { x.fillStyle = '#fff'; x.fillRect(X - 5 * k, Y - 5 * k, 10 * k, 10 * k); x.fillStyle = '#e0131c'; x.fillRect(X - 3 * k, Y - 3 * k, 6 * k, 6 * k); } } else if (art) icon(x, art, X, Y, T, '#0000'); else { x.fillStyle = '#000'; x.fillRect(X - T / 2, Y - T / 2, T, T); x.fillStyle = '#fff'; x.font = `${T * .5}px "Press Start 2P",monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(p.l === 'T' ? '10' : p.l, X, Y + k); } }
      for (const p of b.spots) if (!p.done && stars.has(p.c + ',' + p.r)) icon(x, 'goal', px(p.c * 16 + 14), py(p.r * 16 + 1), Math.round(T * .75), '#000');
      for (const o of s.objs) if (WALK[o.id]) icon(x, WALK[o.id], px(o.c * 16 + 8), py(o.r * 16 + 8), T, '#fff');
      icon(x, 'me', px(hx), py(s.r * 16 + 7), T, '#fff'); arrow(x, px(hx), py(s.r * 16 - 7), Math.max(1, Math.round(k * .8)), true, '#ff3b30'); x.restore();
      const off = b.spots.filter(p => !p.done && !/[-|]/.test(p.l) && (!dark || true)), l = off.filter(p => p.c * 16 + 8 < cx).length, r = off.filter(p => p.c * 16 + 8 > cx + vw).length;
      if (l) tag(x, 6 * d, y0 + 4.5 * T, `◀${l}`, d, 'left'); if (r) tag(x, c.width - 6 * d, y0 + 4.5 * T, `${r}▶`, d, 'right');
    };
  }

  // Between two looks the camera glides to where he is now, for about as long as the next look takes; then it rests.
  let beat = 460, seenAt = 0;
  function run() { cancelAnimationFrame(frame); const go = () => { if (!job) return; const t = Math.abs(cam.tx - cam.fx) + Math.abs(cam.ty - cam.fy) < .5 ? 1 : Math.min(1, (performance.now() - cam.t) / beat); cam.x = cam.fx + (cam.tx - cam.fx) * t; cam.y = cam.fy + (cam.ty - cam.fy) * t; job(); if (t < 1) frame = requestAnimationFrame(go); }; go(); }
  let last = null;
  if (root.addEventListener) root.addEventListener('resize', () => { if (last && last[0].querySelector('[data-s3]')) paint(...last); });
  function paint(el, s) {
    last = [el, s]; { const now = performance.now(), gap = now - seenAt; if (gap > 100 && gap < 1500) beat = Math.round(beat * .6 + Math.max(200, Math.min(600, gap * 1.15)) * .4); if (gap > 100) seenAt = now; }
    const g = s && (s.gfx || s.board && s.board.gfx), strip = g && RGB[g.pal[3] & 63], light = strip && ((strip >> 16) * .3 + (strip >> 8 & 255) * .59 + (strip & 255) * .11) > 150;   // the strip under the game changes colour with the place
    if (light) el.style.setProperty('--bar', css(g.pal[3])); else el.style.removeProperty('--bar');
    job = s && s.gfx && s.kind === 'level' ? level(el, s) : s && s.board ? world(el, s) : null; if (job) run();
  }

  root.GTSmb3Stage = { SIZE, wear, paint, ICONS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
