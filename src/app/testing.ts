import { Account, demoPassword } from './domain';
import { seed } from './seed';
import { storageKeys } from './store';
import { soundKey } from './feedback';
import { assistantKeys } from './assistant/assistant';

/** Snapshots and clears CodeMart browser storage, returning a function that restores it. */
export function isolateStorage(): () => void {
  const keys: [Storage, string][] = [
    [localStorage, storageKeys.records],
    [localStorage, soundKey],
    [sessionStorage, storageKeys.session],
    [sessionStorage, storageKeys.cart],
    [sessionStorage, assistantKeys.history],
    [sessionStorage, assistantKeys.apiKey],
  ];
  const snapshots = keys.map(([storage, key]) => storage.getItem(key));
  keys.forEach(([storage, key]) => storage.removeItem(key));
  // Keep tests silent.
  localStorage.setItem(soundKey, 'false');
  return () =>
    keys.forEach(([storage, key], index) => {
      const value = snapshots[index];
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
    });
}

// Page tests use the API contract; the HTTP integration suite checks Laravel itself.
export function mockSessionApi() {
  const records = seed();
  let user: Account | null = null;
  return spyOn(window, 'fetch').and.callFake(async (url, options) => {
    const path = String(url).replace('/api/', '');
    const payload = JSON.parse(String(options?.body ?? '{}'));
    if (path === 'me') return Response.json({ user });
    if (path === 'products') return Response.json(records.products);
    if (path === 'login') {
      user = records.accounts.find((a) => a.username === payload.username) ?? null;
      if (!user || payload.password !== demoPassword)
        return Response.json({ message: 'Username or password is incorrect.' }, { status: 422 });
      return Response.json({ user });
    }
    if (path === 'logout') {
      user = null;
      return new Response(null, { status: 204 });
    }
    if (path.endsWith('/workspace') && user) return Response.json(records);
    throw Error('Unexpected test API request: ' + path);
  });
}
