import { ApiError, Store, storageKeys } from './store';
import { demoPassword } from './domain';
import { api, isolateStorage, mockSessionApi } from './testing';

describe('CodeMart server-backed session', () => {
  let store: Store;
  let restoreStorage: () => void;
  beforeEach(() => {
    restoreStorage = isolateStorage();
    mockSessionApi();
    store = new Store();
  });
  afterEach(() => restoreStorage());

  it('ignores a stale browser administrator claim and loads the public catalog', async () => {
    sessionStorage.setItem(storageKeys.session, JSON.stringify('admin-demo'));
    await store.restore();
    expect(store.user()).toBeNull();
    expect(store.products().length).toBe(6);
    expect(store.canAccess('admin')).toBeFalse();
  });

  it('restores the server session on refresh and drops private records on logout', async () => {
    await store.login('student', demoPassword);
    const refreshed = new Store();
    await refreshed.restore();
    expect(refreshed.user()?.username).toBe('student');
    await refreshed.logout();
    await store.verifySession();
    expect(store.user()).toBeNull();
    expect(store.orders()).toEqual([]);
  });

  it('keeps a guest bag through login and stores no local identity or credentials', async () => {
    await store.restore();
    await store.toggleCart('angular');
    await store.login('student', demoPassword);
    expect(store.cart().map((p) => p.id)).toEqual(['angular']);
    expect(sessionStorage.getItem(storageKeys.cart)).toBeNull();
    expect(localStorage.getItem(storageKeys.records)).toBeNull();
    expect(sessionStorage.getItem(storageKeys.session)).toBeNull();
    await store.logout();
    await expectAsync(store.login('student', 'incorrect')).toBeRejected();
  });

  it('sends one payment request when an installment is paid twice in quick succession', async () => {
    const fetch = window.fetch as jasmine.Spy;
    await store.login('student', demoPassword);
    const due = store.invoices().find((invoice) => !invoice.paidOn)!;
    const payments = () =>
      fetch.calls.allArgs().filter(([url]) => String(url).endsWith('/payments')).length;
    const [first, second] = await Promise.all([store.payInvoice(due.id), store.payInvoice(due.id)]);
    expect([first, second]).toEqual([true, false]);
    expect(payments()).toBe(1);
    expect(store.paying().size).toBe(0);
    expect(store.invoices().find((invoice) => invoice.id === due.id)?.paidOn).toBeTruthy();
  });

  it('retries a failed checkout with the same key and starts a new key for a new bag', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    api.failNextCheckout = true;
    await expectAsync(store.checkout()).toBeRejected();
    expect(store.cart().map((p) => p.id)).toEqual(['angular']);
    const receipt = await store.checkout();
    expect(receipt.total).toBe(1250);
    expect(store.cart()).toEqual([]);
    expect(api.checkoutKeys[0]).toBe(api.checkoutKeys[1]);
    await store.toggleCart('starter');
    await store.checkout();
    expect(api.checkoutKeys[2]).not.toBe(api.checkoutKeys[0]);
  });

  // Bug found in Phase 13 (docs/testing.md): an expired session at checkout emptied the bag
  // without telling the student why, and the items were lost.
  it('explains an expired session at checkout and puts the bag back after signing in', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    api.expireSession = true;
    const error = await store.checkout().catch((e: unknown) => e);
    expect(error).toEqual(jasmine.any(ApiError));
    expect((error as ApiError).status).toBe(419);
    expect(store.user()).toBeNull();
    expect(store.sessionEnded()).toBeTrue();
    expect(store.cart().length).toBe(0); // the server-side bag went with the session
    await store.login('student', demoPassword);
    expect(store.sessionEnded()).toBeFalse();
    expect(store.cart().map((item) => item.id)).toEqual(['angular']);
  });

  it('does not report an ended session after a normal sign-out', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    await store.logout();
    expect(store.sessionEnded()).toBeFalse();
    await store.login('student', demoPassword);
    expect(store.cart().length).toBe(0); // signing out empties the bag on purpose; nothing is re-added
  });
});
