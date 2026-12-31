import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appIds, sameGame, artFrom } from './wrapped-art.mjs';

test('appIds reads the Steam id out of a cover address and skips the rest', () => {
  assert.deepEqual(appIds({ 'Lies of P': 'https://x/steam/apps/1627720/header.jpg', 'Super Metroid': 'https://cdn2.steamgriddb.com/grid/ab.png' }), { 'lies of p': 1627720 });
});
test('sameGame tells a renamed game from somebody else’s', () => {
  assert.ok(sameGame('nier: automata', 'NieR:Automata™'));
  assert.ok(sameGame('placid duck simulator', 'Placid Plastic Duck Simulator'));
  assert.ok(!sameGame('diablo iv', 'Lootun Demo'));
  assert.ok(!sameGame('the invincible', 'The Universim'));
});
test('artFrom keeps small and full art, and reports a wrong id instead of using it', () => {
  const assets = { asset_url_format: 'steam/apps/1/${FILENAME}?t=2', library_capsule: 's.jpg', library_capsule_2x: 'b.jpg' };
  const { art, wrong } = artFrom({ brotato: 1, thymesia: 2, palworld: 3 }, [{ appid: 1, name: 'Brotato', assets }, { appid: 2, name: 'Vermintide 2', assets }, { appid: 3, name: 'Palworld' }]);
  assert.deepEqual(Object.keys(art), ['brotato']);
  assert.match(art.brotato[0], /\/steam\/apps\/1\/s\.jpg\?t=2$/); assert.match(art.brotato[1], /b\.jpg/);
  assert.equal(wrong.length, 1);
});
