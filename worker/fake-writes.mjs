// Offline Durable Object binding. Separate instances share storage across restarts.
import { TrackerWrites } from './index.mjs';

export function fakeWrites(env) {
  const instances = new Map(), stores = new Map();
  return {
    restart() { instances.clear(); },
    getByName(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      if (!instances.has(name)) {
        let pending = Promise.resolve();
        const writer = new TrackerWrites({
          storage: { get: key => stores.get(name).get(key), put: (key, value) => stores.get(name).set(key, value) },
          blockConcurrencyWhile(fn) {
            pending = pending.then(fn, fn);
            return pending;
          },
        }, env);
        instances.set(name, { fetch: (url, init) => writer.fetch(new Request(url, init)) });
      }
      return instances.get(name);
    },
  };
}
