// The map of Yoshi's Island on the second screen in the game's own pictures. Only for a device that has an art pack made
// from his own copy: the pack holds the pictures, colours and the list of which four pictures make up each tile; which
// tile stands where is what the running game has in memory (yoshi.js). Without a pack yoshi.js draws its own map, and
// this file does nothing. Nothing from the game is in here or anywhere on the site.
(function (root) {
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  // pix1, pix2: pictures of 8 by 8, 64 to a row, a colour number a pixel. set: for each set of pictures the number of each
  // of its 1024, two rows of low halves and two of high ones. def: where each page of tiles starts, then the tiles, a byte
  // of each in turn (four pictures of two bytes). room: each room's set, colours and sky. ic: the small pictures.
  const SIZE = { pix1: [512, 512], pix2: [512, 512], set: [512, 512], def: [512, 128], room: [256, 3], pal: [128, 256], sky: [28, 256], ic: [480, 96] };
  const ICONS = ['red', 'flower', 'y', 'b', 'e', 'q', 'w', 'star1', 'red1', 'flower1', 'me0', 'me1', 'me2', 'me3', 'me4', 'me5', 'me6', 'me7'], TILES = 127 * 64, NONE = 255, EMPTY = 128;   // EMPTY: a screen with nothing in it; the same bit on another number is only a mark
  let pack = null, wearing = '', packs = 0;

  async function wear(art, done) {
    const key = Object.keys(SIZE).map(k => art[k] ? art[k][2] : '').join(); if (key === wearing) return; wearing = key; pack = null;
    if (!Object.keys(SIZE).every(k => art[k])) return done && done();
    const read = async (k) => { const i = Object.assign(new Image(), { src: art[k][2] }); await i.decode(); if (i.width !== SIZE[k][0] || i.height !== SIZE[k][1]) throw new Error('not the size it has to be'); const c = canvas(i.width, i.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); return k === 'ic' ? c : x.getImageData(0, 0, c.width, c.height).data; };
    const one = (d) => d.filter((_, n) => n % 4 === 0), words = (d) => { const w = new Uint32Array(d.length / 4); for (let n = 0; n < w.length; n++) w[n] = (255 << 24 | d[n * 4 + 2] << 16 | d[n * 4 + 1] << 8 | d[n * 4]) >>> 0; return w; };
    try {
      const [p1, p2, set, def, room, pal, sky, ic] = await Promise.all(Object.keys(SIZE).map(read)); if (key !== wearing) return;
      pack = { key: ++packs, pix: [one(p1), one(p2)], set: one(set), def: one(def), room: one(room), pal: words(pal), sky, ic }; if (done) done();
    } catch (e) { if (key === wearing) wearing = ''; }   // our own drawing stays, and the same pack may be tried again
  }
  // A room the pack has: all but two, a boss's inside and a moon, which the game doesn't make out of tiles.
  const on = (no) => !!(pack && no != null && pack.room[no] !== NONE);

  // One of the room's screens, 16 by 16 tiles, as the game draws it: 256 by 256 pixels into `out`, one number each.
  function pixels({ pix, set, def, room, pal }, r, id, out) {
    const s = room[r.no] * 2048, colours = room[256 + r.no] * 128;
    for (let t = 0; t < 256; t++) {
      const at = id * 512 + t * 2, v = r.tiles[at] | r.tiles[at + 1] << 8, p = v >> 8, n = ((def[p * 2] | def[p * 2 + 1] << 8) >> 3) + (v & 255); if (!v || p > 167 || n >= TILES) continue;
      for (let k = 0; k < 4; k++) {
        const w = def[512 + k * 2 * TILES + n] | def[512 + (k * 2 + 1) * TILES + n] << 8, i = w & 1023, no = set[s + i] | set[s + 1024 + i] << 8; if (!no) continue;
        const sheet = pix[no >> 12]; if (!sheet) continue; const from = ((no & 4095) >> 6) * 4096 + (no & 63) * 8, row = colours + (w >> 10 & 7) * 16, X = (t & 15) * 16 + (k & 1) * 8, Y = (t >> 4) * 16 + (k >> 1) * 8, fx = w & 0x4000 ? 7 : 0, fy = w & 0x8000 ? 7 : 0;
        for (let y = 0; y < 8; y++) for (let a = 0; a < 8; a++) { const q = sheet[from + (y ^ fy) * 512 + (a ^ fx)] >> 4; if (q) out[(Y + y) * 256 + X + a] = pal[row + q]; }
      }
    }
    return out;
  }
  function screen(r, id) { const c = canvas(256, 256), x = c.getContext('2d'), d = x.createImageData(256, 256); pixels(pack, r, id, new Uint32Array(d.data.buffer)); x.putImageData(d, 0, 0); return c; }
  // The room at hand: the screens near him, and all of it in small. A room's tiles come once, so they're drawn once.
  let last = { tiles: null };
  function kept(r) {
    if (last.tiles === r.tiles && last.key === pack.key) return last;
    last = { tiles: r.tiles, key: pack.key, near: new Map(), all: null }; return last;
  }
  function near(r, id) { const m = kept(r).near; let c = m.get(id); if (c) m.delete(id); else c = screen(r, id); m.set(id, c); if (m.size > 16) m.delete(m.keys().next().value); return c; }
  const SMALL = 4;   // pixels a tile in the small picture
  function whole(r) {
    const k = kept(r); if (k.all) return k.all; const c = canvas(256 * SMALL, 128 * SMALL), x = c.getContext('2d'), z = 16 * SMALL; x.imageSmoothingQuality = 'high';
    r.ids.forEach((id, n) => { if (id !== EMPTY) x.drawImage(screen(r, id & 63), (n & 15) * z, (n >> 4) * z, z, z); }); return k.all = c;
  }
  function air(x, no, w, h) {   // behind the ground: the colours the game has there, top to bottom
    const g = x.createLinearGradient(0, 0, 0, h), at = pack.room[512 + no] * 28 * 4; for (let i = 0; i < 28; i++) g.addColorStop(i / 27, `rgb(${pack.sky.slice(at + i * 4, at + i * 4 + 3).join()})`); x.fillStyle = g; x.fillRect(0, 0, w, h);
  }

  const cut = new Map();
  function icon(k, z, rim = '#fff') {   // z times as big, with a rim so it stands off the ground
    const key = [pack.key, k, z, rim].join(); if (cut.has(key)) return cut.get(key); const n = ICONS.indexOf(k), r = 3, one = canvas(40 * z + 4 * r, 48 * z + 4 * r), o = one.getContext('2d'); o.imageSmoothingEnabled = false; o.drawImage(pack.ic, n % 12 * 40, (n / 12 | 0) * 48, 40, 48, 2 * r, 2 * r, 40 * z, 48 * z);
    const edge = canvas(one.width, one.height), e = edge.getContext('2d'); e.drawImage(one, 0, 0); e.globalCompositeOperation = 'source-in'; e.fillStyle = rim; e.fillRect(0, 0, edge.width, edge.height);
    const c = canvas(one.width, one.height), x = c.getContext('2d'); for (let i = 0; i < 16; i++) x.drawImage(edge, Math.round(Math.cos(i * Math.PI / 8) * r), Math.round(Math.sin(i * Math.PI / 8) * r)); x.drawImage(one, 0, 0);
    if (cut.size > 60) cut.clear(); cut.set(key, c); return c;
  }
  const put = (x, k, X, Y, z, rim) => { const c = icon(k, z, rim); x.drawImage(c, Math.round(X - c.width / 2), Math.round(Y - c.height / 2)); };
  // What a coin or flower is found in; the rest are just there. A cloud says which of the two comes out of it.
  const IN = { y: 'y', b: 'b', e: 'e', q: 'q', w: 'w', h: 'w' };

  const T = 32;   // the big picture is made at twice the game's size and then fitted, so its pixels stay even
  let desk = null;
  function big(c, s, WIDE, HIGH) {
    const r = s.room, [x0, y0] = root.GTYoshi.frame(s), d = root.devicePixelRatio || 1, w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (!w || !h) return; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    desk = desk || canvas(WIDE * T, HIGH * T); const x = desk.getContext('2d'), px = (v) => (v - x0) * T, py = (v) => (v - y0) * T; x.imageSmoothingEnabled = false; air(x, r.no, desk.width, desk.height);
    if (r.tiles && r.got >= r.blocks) for (let b = Math.max(0, Math.floor(y0 / 16)); b < 8 && b * 16 < y0 + HIGH; b++) for (let a = Math.max(0, Math.floor(x0 / 16)); a < 16 && a * 16 < x0 + WIDE; a++) { const id = r.ids[b * 16 + a]; if (id !== EMPTY) x.drawImage(near(r, id & 63), px(a * 16), py(b * 16), 16 * T, 16 * T); }
    for (const p of r.left) { if (p.x + .5 < x0 - 2 || p.x + .5 > x0 + WIDE + 2 || p.y + .5 < y0 - 2 || p.y + .5 > y0 + HIGH + 2) continue; const X = px(p.x + .5), Y = py(p.y + .5), k = IN[p.k];
      if (!k) put(x, p.red ? 'red' : 'flower', X, p.k === 'p' ? Y - T * .6 : Y, p.red ? 3 : 2); else { if (p.k === 'h') x.globalAlpha = .6; put(x, k, X, Y, 2); x.globalAlpha = 1; if (/[eqwh]/.test(p.k)) put(x, p.red ? 'red' : 'flower', X + T * .75, Y + T * .7, p.red ? 2 : 1); } }
    const hold = (v, from, size) => Math.max(from + 1.5, Math.min(from + size - 1.5, v)); put(x, 'me' + ((s.hue || 0) & 7), px(hold(s.x + 1, x0, WIDE)), py(hold(s.y + 1, y0, HIGH)), 3);
    const o = c.getContext('2d'); o.imageSmoothingQuality = 'high'; o.drawImage(desk, 0, 0, w, h);
  }
  function small(c, s, WIDE, HIGH) {
    const r = s.room, [x0, y0] = root.GTYoshi.frame(s), d = root.devicePixelRatio || 1, w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (!w || !h || !r.box) return; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext('2d'), [a0, b0, a1, b1] = r.box, top = Math.max(0, b0 - 8), wide = a1 - a0 + 6, high = b1 - top, z = Math.min(w / wide, h / high), X = (v) => (w - wide * z) / 2 + (v - a0 + 3) * z, Y = (v) => (h - high * z) / 2 + (v - top) * z;
    air(x, r.no, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(whole(r), X(0), Y(0), 256 * z, 128 * z);
    x.fillStyle = '#0007'; x.beginPath(); x.rect(0, 0, w, h); x.rect(X(x0 + WIDE), Y(y0), -WIDE * z, HIGH * z); x.fill(); x.lineWidth = Math.round(1.6 * d); x.strokeStyle = '#fff'; x.strokeRect(X(x0), Y(y0), WIDE * z, HIGH * z);
    const dot = (p, q, R, fill) => { x.beginPath(); x.arc(p, q, R, 0, 7); x.fillStyle = fill; x.fill(); x.lineWidth = Math.max(1, d); x.strokeStyle = '#fff'; x.stroke(); }, hold = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), R = 3 * d;
    for (const p of r.left) dot(X(p.x + .5), hold(Y(p.y + .5), R, h - R), R * .85, p.red ? '#e0131c' : '#2a72c8'); dot(hold(X(s.x + 1), R, w - R), hold(Y(s.y + 1), R * 1.2, h - R * 1.2), R * 1.2, '#35c843');
  }
  function paint(el, s) {
    if (!pack || !s || !s.room) return; const G = root.GTYoshi, a = el.querySelector('canvas.yi-near'), b = el.querySelector('canvas.yi-all');
    if (a) big(a, s, G.WIDE, G.HIGH); if (b) small(b, s, G.WIDE, G.HIGH);
  }

  root.GTYoshiStage = { SIZE, ICONS, on, wear, paint, pixels, screen };
})(typeof globalThis !== 'undefined' ? globalThis : this);
