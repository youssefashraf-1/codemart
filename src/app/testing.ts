import { Account, addMonths, cohorts, demoPassword, today } from './domain';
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
    const listed = cohorts.map((c) => ({
      ...c,
      installments: [c.price / 3, c.price / 3, c.price / 3],
    }));
    if (path === 'cohorts') return Response.json(listed);
    const cohort = listed.find((c) => path === 'cohorts/' + c.track);
    if (cohort) {
      const schedule = [1, 2, 3].map((number) => ({
        number,
        amount: cohort.price / 3,
        dueOn: addMonths(today(), number - 1),
      }));
      return Response.json({ ...cohort, schedule, enrolledOn: null, invoices: [] });
    }
    const paying = /^invoices\/(.+)\/payments$/.exec(path);
    if (paying && user) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const invoice = records.invoices.find((i) => i.id === decodeURIComponent(paying[1]));
      if (!invoice) return Response.json({ message: 'Not found.' }, { status: 404 });
      if (invoice.paidOn)
        return Response.json({ message: 'This invoice is already paid.' }, { status: 409 });
      invoice.paidOn = today();
      return new Response(null, { status: 204 });
    }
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
    if (path === 'student/workspace' && user) {
      // Laravel scopes a student's workspace to their own rows.
      const mine = <T extends { studentId: string }>(rows: T[]) =>
        rows.filter((row) => row.studentId === user!.id);
      return Response.json({
        ...records,
        invoices: mine(records.invoices),
        enrollments: mine(records.enrollments),
        orders: mine(records.orders),
      });
    }
    if (path.endsWith('/workspace') && user) return Response.json(records);
    throw Error('Unexpected test API request: ' + path);
  });
}
