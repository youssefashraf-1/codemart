import { Injectable, computed, signal } from '@angular/core';
import {
  Account,
  BudgetEntry,
  Cohort,
  CohortDetail,
  Invoice,
  PayrollTerms,
  Preferences,
  Product,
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
  private readonly carts = signal(this.readCarts());
  readonly cart = computed(() => {
    const ids = this.carts()[this.user()?.id ?? 'guest'] ?? [];
    return this.products().filter((p) => ids.includes(p.id));
  });
  private checkoutKey = '';
  /** Invoice IDs with a payment request in flight, so a double-click cannot send a second one. */
  private readonly payingIds = signal<ReadonlySet<string>>(new Set());
  readonly paying = this.payingIds.asReadonly();

  private readCarts(): Record<string, string[]> {
    try {
      return JSON.parse(sessionStorage.getItem(storageKeys.cart) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (method !== 'GET') {
      headers['X-XSRF-TOKEN'] = cookie('XSRF-TOKEN');
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch('/api/' + path, {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 419) this.clearIdentity();
      throw new Error(
        (Object.values(error.errors ?? {}).flat()[0] as string) ||
          error.message ||
          'The request failed.',
      );
    }
    if (response.status === 204) return undefined as T;
    if (response.headers.get('content-type')?.startsWith('text/plain'))
      return (await response.text()) as T;
    return response.json();
  }

  private clearIdentity() {
    this.identity.set(null);
    this.records.set(emptyRecords());
    this.checkoutKey = '';
  }

  private async load(user: Account | null) {
    this.clearIdentity();
    if (user) {
      const path = user.role === 'student' ? 'student/workspace' : 'finance/workspace';
      const records = await this.request<Records>(path);
      this.records.set(records);
      this.identity.set(user);
    } else {
      this.records.set({ ...emptyRecords(), products: await this.request<Product[]>('products') });
    }
  }

  async restore() {
    // Discard obsolete local credentials and role claims from Milestone 1.
    localStorage.removeItem(storageKeys.records);
    sessionStorage.removeItem(storageKeys.session);
    await this.load((await this.request<{ user: Account | null }>('me')).user);
  }

  async verifySession() {
    try {
      const { user } = await this.request<{ user: Account | null }>('me');
      if (user?.id !== this.user()?.id || user?.role !== this.user()?.role) await this.load(user);
      else this.identity.set(user);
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
    await this.load(user);
    const carts = { ...this.carts() };
    if (user.role === 'student' && carts['guest']?.length) {
      carts[user.id] = [...new Set([...(carts[user.id] ?? []), ...carts['guest']])];
      delete carts['guest'];
      this.saveCarts(carts);
    }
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

  private saveCarts(carts: Record<string, string[]>) {
    sessionStorage.setItem(storageKeys.cart, JSON.stringify(carts));
    this.carts.set(carts);
    this.checkoutKey = '';
  }

  toggleCart(id: string) {
    const user = this.user();
    if (user && user.role !== 'student') throw new Error('Switch to a student account to shop.');
    if (!this.products().some((p) => p.id === id)) throw new Error('This product is unavailable.');
    const key = user?.id ?? 'guest',
      current = this.carts()[key] ?? [];
    this.saveCarts({
      ...this.carts(),
      [key]: current.includes(id) ? current.filter((p) => p !== id) : [...current, id],
    });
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

  async checkout() {
    const user = this.user();
    if (!user || !this.cart().length) throw new Error('Sign in and add an item to your bag first.');
    this.checkoutKey ||= crypto.randomUUID();
    const result = await this.write<{ id: string }>('orders', 'POST', {
      products: this.cart().map((p) => p.id),
      requestId: this.checkoutKey,
    });
    this.saveCarts({ ...this.carts(), [user.id]: [] });
    return result.id;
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
  report(month: string) {
    if (!this.canAccess('admin', 'accountant'))
      throw new Error('This action is unavailable for your account.');
    return monthlyReport(this.records(), month);
  }
}
