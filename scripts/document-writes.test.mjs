// Exercise the page scripts with two quick actions and a write from another device.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

async function page(name, initial, fresh, apply) {
  const posts = [], alerts = [];
  let current = fresh, active = 0, peak = 0;
  const ctx = vm.createContext({
    document: { addEventListener() {}, getElementById() { return null; } },
    FamilyAuth: { canWrite: () => true }, WORKER: { url: 'https://w.dev', headers: () => ({}) },
    alert: message => alerts.push(message), G: [{ id: 7, p: 'switch', t: 'Seven' }], IGDB: {},
    async fetch(url, init) {
      if (!init.body) return Response.json(url.endsWith('/' + name) ? initial : {});
      const body = JSON.parse(init.body);
      posts.push(body);
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      if (body.base != null && body.base !== current.updatedAt) return Response.json(current, { status: 409 });
      current = { ...apply(current, body), updatedAt: 'save' + posts.length };
      return Response.json(current);
    },
  });
  for (const file of ['shelf.js', 'board.js']) {
    vm.runInContext(await readFile(new URL('../' + file, import.meta.url), 'utf8'), ctx);
  }
  if (name === 'shelf') ctx.Shelf.load(); else ctx.Board.load();
  await new Promise(resolve => setImmediate(resolve));
  return { ...ctx, check() {
    assert.deepEqual(alerts, []);
    assert.equal(peak, 1);
    assert.deepEqual(posts.map(p => p.base), [initial.updatedAt, fresh.updatedAt, 'save2']);
    return current;
  } };
}

await test('Shelf queues quick add and skip, replaying the add on the fresh shelf', async () => {
  const initial = { copies: [], skip: [], updatedAt: 'old' };
  const { Shelf, check } = await page('shelf', initial, { ...initial, skip: [1], updatedAt: 'remote' },
    (d, b) => b.copy ? { ...d, copies: [...d.copies, b.copy] } : { ...d, skip: [...d.skip, b.g] });
  await Promise.all([Shelf.quick(7, 'physical'), Shelf.skip(9)]);
  const d = check();
  assert.deepEqual(d.skip, [1, 9]);
  assert.deepEqual(d.copies.map(c => c.g), [7]);
});

await test('Board queues both moves and keeps a concurrent note on the same card', async () => {
  const a = { id: 'b00000001', t: 'First', col: 'inbox' };
  const b = { id: 'b00000002', t: 'Second', col: 'inbox' };
  const initial = { cards: [a, b], updatedAt: 'old' };
  const fresh = { cards: [{ ...a, n: 'keep me' }, b], updatedAt: 'remote' };
  const { Board, check } = await page('board', initial, fresh,
    (d, body) => ({ cards: d.cards.map(c => c.id === body.card.id ? body.card : c) }));
  await Promise.all([Board.move(a.id, 'want'), Board.move(b.id, 'done')]);
  const d = check();
  assert.equal(d.cards[0].n, 'keep me');
  assert.deepEqual(d.cards.map(c => c.col), ['want', 'done']);
});

console.log(`\n${pass}/${pass + fail} passing`);
if (fail) process.exit(1);
