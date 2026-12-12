import { Injectable, computed, signal } from '@angular/core';
import {
  Account,
  Bag,
  BudgetEntry,
  Cohort,
  CohortDetail,
  FinanceReport,
  Invoice,
  PaymentRecord,
  PayrollTerms,
  Preferences,
  Product,
  Receipt,
  Records,
  Role,
  Track,
  monthlyReport,
  tracks,
} from './domain';

export const storageKeys = {
  records: 'codemart.records.v1',
  session: 'codemart.session.v1',
  cart: 'codemart.cart.v1',
  track: 'codemart_track',
};

export interface Registration {
  username: string;
  name: string;
  email: string;
  track: Track;
  card: string;
  avatar: string;
  password: string;
  preferences: Preferences;
}

/**
 * A failed API call. `status` is the HTTP status, or 0 when Laravel could not be reached,
 * so pages can tell a missing record (404) from a permission problem (403) or a dropped connection.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  /** Worth trying again: the connection dropped or the server failed, not a refusal. */
  get retryable() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

function emptyRecords(): Records {
  return {
    accounts: [],
    products: [],
    instructors: [],
    payroll: [],
    invoices: [],
    enrollments: [],
    orders: [],
    budget: [],
  };
}

function cookie(name: string) {
  const raw = document.cookie.split('; ').find((part) => part.startsWith(name + '='));
  return raw ? decodeURIComponent(raw.slice(name.length + 1)) : '';
}

@Injectable({ providedIn: 'root' })
export class Store {
  private readonly records = signal<Records>(emptyRecords());
  private readonly identity = signal<Account | null>(null);
  readonly user = this.identity.asReadonly();
  readonly products = computed(() => this.records().products.filter((p) => p.active));
  readonly invoices = computed(() => this.records().invoices);
  readonly enrollments = computed(() => this.records().enrollments);
  readonly orders = computed(() => (this.user()?.role === 'student' ? this.records().orders : []));
  readonly people = computed(() => this.records().accounts);
  readonly catalogue = computed(() => (this.canAccess('admin') ? this.records().products : []));
  readonly instructors = computed(() => this.records().instructors);
  readonly preferredTrack = signal<Track | null>(
    tracks.find((t) => t === cookie(storageKeys.track)) ?? null,
  );
  // The bag itself lives in the Laravel session; this is the latest copy the server returned.
  private readonly bag = signal<Bag>({ items: [], total: 0, count: 0 });
  readonly cart = computed(() => this.bag().items);
  readonly bagTotal = computed(() => this.bag().total);
  readonly bagReady = computed(
    () => this.cart().length > 0 && this.cart().every((i) => i.available),
  );
  private checkoutKey = '';
  /**
   * Set when Laravel ends a signed-in session (idle timeout or sign-out elsewhere). The bag lived
   * in that session, so its product IDs are kept here and put back after the student signs in.
   */
  readonly sessionEnded = signal(false);
  private lostBag: string[] = [];
  /** Invoice IDs with a payment request in flight, so a double-click cannot send a second one. */
  private readonly payingIds = signal<ReadonlySet<string>>(new Set());
  readonly paying = this.payingIds.asReadonly();

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (method !== 'GET') {
      headers['X-XSRF-TOKEN'] = cookie('XSRF-TOKEN');
      headers['Content-Type'] = 'application/json';
    }
    let response: Response;
    try {
      response = await fetch('/api/' + path, {
        method,
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(body),
      });
    } catch {
      throw new ApiError(
        'CodeMart could not reach the server. Check your connection and try again.',
        0,
      );
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 419) this.endSession();
      throw new ApiError(
        (Object.values(error.errors ?? {}).flat()[0] as string) ||
          error.message ||
          'The request failed.',
        response.status,
      );
    }
    if (response.status === 204) return undefined as T;
    if (response.headers.get('content-type')?.startsWith('text/plain'))
      return (await response.text()) as T;
    return response.json();
  }

  private endSession() {
    if (this.user()) {
      this.lostBag = [...new Set([...this.lostBag, ...this.bag().items.map((i) => i.id)])];
      this.sessionEnded.set(true);
    }
    this.clearIdentity();
  }

  /** Refills the server bag with what an expired session lost, once the student is back. */
  private async recoverBag() {
    const lost = this.lostBag;
    this.lostBag = [];
    this.sessionEnded.set(false);
    if (!lost.length || this.user()?.role !== 'student') return;
    const inBag = new Set(this.cart().map((i) => i.id));
    for (const id of lost.filter((id) => !inBag.has(id)))
      await this.request('bag/' + encodeURIComponent(id), 'POST').catch(() => undefined);
    this.setBag(await this.request<Bag>('bag'));
  }

  private clearIdentity() {
    this.identity.set(null);
    this.records.set(emptyRecords());
    this.setBag({ items: [], total: 0, count: 0 });
  }

  private setBag(bag: Bag) {
    const before = this.bag()
      .items.map((i) => i.id)
      .join();
    this.bag.set(bag);
    // A different bag is a different checkout attempt; an unchanged bag reuses the key so retries stay idempotent.
    if (bag.items.map((i) => i.id).join() !== before) this.checkoutKey = '';
  }

  private async load(user: Account | null) {
    this.clearIdentity();
    if (user) {
      const path = user.role === 'student' ? 'student/workspace' : 'finance/workspace';
      const [records, bag] = await Promise.all([
        this.request<Records>(path),
        user.role === 'student' ? this.request<Bag>('bag') : null,
      ]);
      this.records.set(records);
      this.identity.set(user);
      if (bag) this.setBag(bag);
    } else {
      const [products, bag] = await Promise.all([
        this.request<Product[]>('products'),
        this.request<Bag>('bag'),
      ]);
      this.records.set({ ...emptyRecords(), products });
      this.setBag(bag);
    }
    // Laravel sets the last-selected-track cookie on an account's first visit; pick it up.
    const saved = tracks.find((t) => t === cookie(storageKeys.track));
    if (saved && !this.preferredTrack()) this.preferredTrack.set(saved);
  }

  async restore() {
    // Discard obsolete local credentials and role claims from Milestone 1.
    localStorage.removeItem(storageKeys.records);
    sessionStorage.removeItem(storageKeys.session);
    sessionStorage.removeItem(storageKeys.cart); // The bag moved to the server session.
    await this.load((await this.request<{ user: Account | null }>('me')).user);
  }

  async verifySession() {
    try {
      const { user } = await this.request<{ user: Account | null }>('me');
      if (user?.id !== this.user()?.id || user?.role !== this.user()?.role) {
        if (!user) this.endSession(); // signed out by Laravel, e.g. the idle timeout
        await this.load(user);
      } else this.identity.set(user);
    } catch {
      this.clearIdentity();
    }
  }

  canAccess(...roles: Role[]) {
    const user = this.user();
    return !!user && roles.includes(user.role);
  }

  rememberTrack(track: Track | null) {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie =
      storageKeys.track +
      '=' +
      (track ?? '') +
      '; Max-Age=' +
      (track ? 2592000 : 0) +
      '; SameSite=Lax' +
      secure;
    this.preferredTrack.set(track);
  }

  private async signIn(path: string, data: unknown) {
    await this.request('me'); // Obtain a fresh CSRF cookie, including after an expired session.
    const { user } = await this.request<{ user: Account }>(path, 'POST', data);
    await this.load(user); // Laravel keeps the guest's session bag when a student signs in.
    await this.recoverBag();
  }

  login(username: string, password: string) {
    return this.signIn('login', { username, password });
  }
  async signup(input: Registration) {
    await this.signIn('register', input);
    this.rememberTrack(input.track);
  }
  async logout() {
    await this.request('logout', 'POST');
    await this.load(null);
  }
  async updateProfile(
    data: Pick<Account, 'name' | 'email' | 'track' | 'card' | 'avatar' | 'preferences'>,
  ) {
    this.identity.set((await this.request<{ user: Account }>('profile', 'PUT', data)).user);
  }
  async deleteProfile(password: string) {
    await this.request('profile', 'DELETE', { password });
    await this.load(null);
  }

  async toggleCart(id: string) {
    const user = this.user();
    if (user && user.role !== 'student') throw new Error('Switch to a student account to shop.');
    const inBag = this.cart().some((p) => p.id === id);
    this.setBag(
      await this.request<Bag>('bag/' + encodeURIComponent(id), inBag ? 'DELETE' : 'POST'),
    );
    return !inBag;
  }

  private async write<T>(path: string, method: string, body?: unknown) {
    const result = await this.request<T>(path, method, body);
    const user = this.user();
    if (user)
      this.records.set(
        await this.request<Records>(
          user.role === 'student' ? 'student/workspace' : 'finance/workspace',
        ),
      );
    return result;
  }

  /** Places the order for the server-side bag. Retrying after a failure reuses the key, so it cannot buy twice. */
  async checkout() {
    if (!this.canAccess('student') || !this.cart().length)
      throw new Error('Sign in and add an item to your bag first.');
    if (!this.bagReady()) throw new Error('Remove unavailable items from your bag to continue.');
    this.checkoutKey ||= crypto.randomUUID();
    const receipt = await this.write<Receipt>('orders', 'POST', { requestId: this.checkoutKey });
    this.setBag(await this.request<Bag>('bag'));
    return receipt;
  }
  product(id: string) {
    return this.request<Product>('products/' + encodeURIComponent(id));
  }
  receipt(id: string) {
    return this.request<Receipt>(
      (this.canAccess('student') ? 'orders/' : 'finance/orders/') + encodeURIComponent(id),
    );
  }
  listCohorts() {
    return this.request<Cohort[]>('cohorts');
  }
  cohort(track: Track) {
    return this.request<CohortDetail>('cohorts/' + encodeURIComponent(track));
  }
  enroll(track: Track) {
    return this.write('enrollments', 'POST', { track });
  }
  /** Returns false without a request when this invoice is already being paid. */
  async payInvoice(id: string) {
    if (this.payingIds().has(id)) return false;
    this.payingIds.update((ids) => new Set(ids).add(id));
    try {
      await this.write('invoices/' + encodeURIComponent(id) + '/payments', 'POST');
      return true;
    } finally {
      this.payingIds.update((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  }
  createInvoice(input: Pick<Invoice, 'studentId' | 'track' | 'amount' | 'dueOn' | 'label'>) {
    return this.write('finance/invoices', 'POST', input);
  }
  saveBudget(input: BudgetEntry) {
    return this.write('finance/budget', 'PUT', input);
  }
  deleteBudget(id: string) {
    return this.write('finance/budget/' + encodeURIComponent(id), 'DELETE');
  }
  savePayroll(input: PayrollTerms) {
    return this.write('finance/payroll', 'PUT', input);
  }
  saveProduct(input: Product) {
    return this.write('admin/products', 'PUT', input);
  }
  download(order: string, product: string) {
    return this.request<string>(
      'orders/' + encodeURIComponent(order) + '/downloads/' + encodeURIComponent(product),
    );
  }
  private staffOnly() {
    if (!this.canAccess('admin', 'accountant'))
      throw new Error('This action is unavailable for your account.');
  }
  /** The month's department totals, payroll and source ledger, calculated by Laravel from MySQL. */
  async financeReport(month: string) {
    this.staffOnly();
    return this.request<FinanceReport>('finance/reports/' + encodeURIComponent(month));
  }
  /** The server's JSON export: the department report, or only instructor payroll. */
  async financeExport(month: string, onlyPayroll = false) {
    this.staffOnly();
    const path =
      'finance/reports/' + encodeURIComponent(month) + (onlyPayroll ? '/payroll' : '/export');
    return this.request<unknown>(path);
  }
  /** The payment recorded for one invoice, for tracing a report entry to its source. */
  async paymentRecord(invoiceId: string) {
    this.staffOnly();
    return this.request<PaymentRecord>('finance/payments/' + encodeURIComponent(invoiceId));
  }
  report(month: string) {
    if (!this.canAccess('admin', 'accountant'))
      throw new Error('This action is unavailable for your account.');
    return monthlyReport(this.records(), month);
  }
}
