// Live stats on the second screen: the page's side of the bridge app (bridge/), and the list of
// games that have a live view. Each game is its own file (smrpg.js, yoshi.js) that calls GTLive.register().
//
// A game module: { ref: RetroAchievements id, id: the tracker's id, title, crc: [ROM checksums],
//   ranges(prev) -> [[address, bytes], ...], decode(get, prev) -> state or null, view(state, opts) -> HTML,
//   look: its name in companion-looks.css, optional,
//   begin: what to say before a game is started, lacks(get) -> only some of the memory came, part: what to say then, optional }
// Addresses are RetroAchievements ones, the same as on the site: for the SNES, work RAM starts at 0
// and the cartridge's own RAM at 0x20000.
//
// The bridge can only read. Nothing here or in a game module may ever need to write: RetroArch drops
// out of hardcore the moment memory is written.
(function (root) {
  const BASE = 'http://127.0.0.1:55380/v1/';
  const games = [];
  const hex = (n) => n.toString(16);

  function bytes(s) {
    if (typeof s !== 'string' || s.length % 2 || /[^0-9a-f]/.test(s)) return null;
    return Uint8Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
  }
  // What a decode() reads with: u8/u16 by address, null for anything the emulator didn't give.
  function reader(ranges, mem) {
    const got = ranges.map(([at, n]) => ({ at, n, b: bytes(mem && mem[hex(at)]) })).filter(x => x.b && x.b.length === x.n);
    const u8 = (a) => { const r = got.find(x => a >= x.at && a < x.at + x.n); return r ? r.b[a - r.at] : null; };
    const u16 = (a) => { const lo = u8(a), hi = u8(a + 1); return lo == null || hi == null ? null : lo | hi << 8; };
    return { u8, u16, bit: (a, n) => { const v = u8(a); return v == null ? null : !!(v >> n & 1); }, list: (a, n) => Array.from({ length: n }, (_, i) => u8(a + i)) };
  }

  async function get(path) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
    try {
      const res = await fetch(BASE + path, { signal: ctl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`bridge answered ${res.status}`);
      return await res.json();
    } finally { clearTimeout(t); }
  }
  let playing = '';
  const status = () => get('status').then(r => { const g = r.ra ? r.ra.game : playing; if (g !== playing) { playing = g; apart.clear(); } return r.ra || null; });
  // RetroArch answers one question per frame of the game, so what lies close together is asked for in one piece:
  // up to 2048 bytes, the bridge's most, and never across a multiple of 8 KB, where one kind of memory can end.
  const apart = new Map(), alone = (a) => apart.get(a) > 2;   // how often a piece only came by itself in this game: once can be a lost answer
  function joined(ranges) {
    const out = [];
    for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
      const [at, n] = r, last = out[out.length - 1], end = last && Math.max(last.at + last.n, at + n);
      if (last && !alone(at) && !alone(last.at) && end - last.at <= 2048 && last.at >> 13 === end - 1 >> 13) { last.n = end - last.at; last.of.push(r); }
      else out.push({ at, n, of: [r] });
    }
    return out;
  }
  const ask = (ranges) => get('read?r=' + ranges.map(([a, n]) => `${hex(a)}:${n}`).join(',')).then(r => r.mem || {});
  async function read(ranges) {
    const big = joined(ranges), whole = big.map(b => [b.at, b.n]), mem = await ask(whole);
    // A piece that didn't come: maybe something in between can't be read. Its parts, then.
    const lost = big.filter(b => b.of.length > 1 && mem[hex(b.at)] == null).flatMap(b => b.of);
    for (const b of big) if (b.of.length > 1 && mem[hex(b.at)] != null) for (const [a] of b.of) apart.delete(a);
    if (!lost.length) return reader(whole, mem);
    const more = await ask(lost).catch(() => ({})); for (const [a] of lost) if (more[hex(a)] != null) apart.set(a, (apart.get(a) || 0) + 1);
    return reader([...lost, ...whole], { ...mem, ...more });
  }

  const forRef = (src, ref) => src === 'ra' ? games.find(m => String(m.ref) === String(ref)) || null : null;
  // Newer RetroArch builds leave the checksum out of GET_STATUS, so then the file name has to do, and
  // one that says it's another region or a hack (`not`) is turned away.
  const forStatus = (ra) => {
    if (!ra || !/^(PLAYING|PAUSED)$/.test(ra.state)) return null;
    return games.find(m => ra.crc ? m.crc.includes(ra.crc) : m.file.test(ra.game || '') && !(m.not && m.not.test(ra.game))) || null;
  };
  // What the jump coach saw at the last miss, or null: it's a helper started from Beast, so most of the time nobody answers.
  const coach = async () => fetch('http://127.0.0.1:55381/', { signal: AbortSignal.timeout(800), cache: 'no-store' }).then(r => r.json()).then(x => {
    const n = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;   // it goes on the page, so only what it can mean gets through
    return x && /^(early|late|twice|none)$/.test(x.v) && n(x.n, 1, 100) && n(x.f, 0, 60) && n(x.lean, -400, 400) && n(x.age, 0, 4000) ? { v: x.v, n: x.n, f: x.f, lean: x.lean } : null;
  }).catch(() => null);
  root.GTLive = { coach, games, register: (m) => { games.push(m); }, bytes, reader, joined, status, read, forRef, forStatus };
})(typeof globalThis !== 'undefined' ? globalThis : this);
