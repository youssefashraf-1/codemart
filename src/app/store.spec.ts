import { Store, storageKeys } from './store';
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
});
