import test from 'node:test';
import assert from 'node:assert/strict';

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };
}

globalThis.localStorage = createMockLocalStorage();

const { storage, getWatchlistKey, getProgressKey } = await import('../src/utils/storage.js');

test('storage.set and storage.get round-trip JSON values', () => {
  globalThis.localStorage.clear();
  storage.set('prefs', { theme: 'dark', items: [1, 2, 3] });
  assert.deepEqual(storage.get('prefs'), { theme: 'dark', items: [1, 2, 3] });
});

test('storage.get returns defaultValue when key is missing', () => {
  globalThis.localStorage.clear();
  assert.deepEqual(storage.get('missing', { ok: false }), { ok: false });
});

test('storage.get recovers from corrupted JSON and removes the malformed entry', () => {
  globalThis.localStorage.clear();
  globalThis.localStorage.setItem('apex_watch_broken', '{not-valid-json');
  const result = storage.get('broken', []);
  assert.deepEqual(result, []);
  assert.equal(globalThis.localStorage.getItem('apex_watch_broken'), null);
});

test('storage key helpers format profile keys consistently', () => {
  assert.equal(getWatchlistKey('p1'), 'watchlist_p1');
  assert.equal(getProgressKey('p1'), 'progress_p1');
});
