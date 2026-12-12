import {
  Account,
  addMonths,
  cohorts,
  demoPassword,
  FinanceReport,
  LedgerEntry,
  monthlyReport,
  monthOf,
  Receipt,
  Records,
  today,
  total,
} from './domain';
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

/** Laravel's monthly report shape, built from the mock records (backend/tests/finance_report.php checks Laravel's sums). */
export function mockReport(records: Records, month: string): FinanceReport {
  const base = monthlyReport(records, month);
  const inMonth = (date: string | null) => !!date && monthOf(date) === month;
  const ledger: LedgerEntry[] = [
    ...records.orders
      .filter((o) => inMonth(o.date))
      .flatMap((o) =>
        o.lines.map((l) => ({
          id: `sale-${o.id}-${l.productId}`,
          source: 'sale' as const,
          ref: o.id,
          date: o.date,
          track: l.track,
          label: l.name,
          detail: l.kind,
          amount: l.price,
          royalty: l.royalty,
          productId: l.productId,
        })),
      ),
    ...records.invoices
      .filter((i) => inMonth(i.paidOn))
      .map((i) => ({
        id: 'payment-' + i.id,
        source: 'payment' as const,
        ref: i.id,
        date: i.paidOn!,
        track: i.track,
        label: i.label,
        detail: i.id,
        amount: i.amount,
      })),
    ...base.budgetEntries.map((b) => ({
      id: 'budget-' + b.id,
      source: b.type === 'Income' ? ('income' as const) : ('expense' as const),
      ref: b.id,
      date: b.date,
      track: b.track,
      label: b.label,
      detail: b.type,
      amount: b.amount,
    })),
    ...base.payroll.map((p) => ({
      id: 'payroll-' + p.id,
      source: 'payroll' as const,
      ref: p.id,
      date: addMonths(month + '-01', 1),
      track: p.track,
      label: p.name + ' · net pay',
      detail: 'Salary and royalties',
      amount: p.net,
      royalty: p.royalties,
    })),
  ];
  const income = total(base.departments.map((d) => d.income));
  const expenses = total(base.departments.map((d) => d.expenses));
  return { ...base, ledger, totals: { income, expenses, balance: total([income, -expenses]) } };
}

// Page tests use the API contract; the HTTP integration suite checks Laravel itself.
/**
 * Set `api.failNextCheckout` to make the next POST /orders fail like a dropped connection,
 * and `api.offline` to make every request fail before it reaches Laravel.
 */
export const api = {
  failNextCheckout: false,
  offline: false,
  /** Set to end the signed-in session the way Laravel's idle timeout does (session and bag gone). */
  expireSession: false,
  checkoutKeys: [] as string[],
};

export function mockSessionApi() {
  const records = seed();
  let user: Account | null = null;
  let bag: string[] = []; // Laravel's session bag: survives login, cleared on logout.
  const orders = new Map<string, Receipt>();
  api.failNextCheckout = false;
  api.offline = false;
  api.expireSession = false;
  api.checkoutKeys = [];
  const bagBody = () => {
    const items = bag
      .map((id) => records.products.find((p) => p.id === id)!)
      .map((p) => ({ ...p, available: p.active }));
    const live = items.filter((i) => i.available);
    return { items, total: live.reduce((sum, i) => sum + i.price, 0), count: live.length };
  };
  return spyOn(window, 'fetch').and.callFake(async (url, options) => {
    if (api.offline) throw new TypeError('Failed to fetch');
    if (api.expireSession) {
      api.expireSession = false;
      user = null;
      bag = [];
      // Laravel rejects a write from the expired session's stale CSRF token.
      if ((options?.method ?? 'GET') !== 'GET')
        return Response.json({ message: 'CSRF token mismatch.' }, { status: 419 });
    }
    const path = String(url).replace('/api/', '');
    const method = options?.method ?? 'GET';
    const payload = JSON.parse(String(options?.body ?? '{}'));
    if (path === 'me') return Response.json({ user });
    if (path === 'products') return Response.json(records.products);
    if (path.startsWith('products/')) {
      const item = records.products.find((p) => 'products/' + p.id === path);
      return item
        ? Response.json({ ...item, instructorName: item.instructorId ? 'Dina Sami' : '' })
        : Response.json({ message: 'This product is unavailable.' }, { status: 404 });
    }
    if (path === 'bag') return Response.json(bagBody());
    const bagItem = /^bag\/(.+)$/.exec(path);
    if (bagItem) {
      const id = decodeURIComponent(bagItem[1]);
      bag = method === 'DELETE' ? bag.filter((b) => b !== id) : [...new Set([...bag, id])];
      return Response.json(bagBody());
    }
    if (path === 'orders' && method === 'POST' && user) {
      api.checkoutKeys.push(payload.requestId);
      if (api.failNextCheckout) {
        api.failNextCheckout = false;
        return Response.json({ message: 'The request failed.' }, { status: 500 });
      }
      const existing = orders.get(payload.requestId);
      if (existing) return Response.json(existing);
      const lines = bagBody().items.map(({ id, name, track, kind, price }) => ({
        productId: id,
        name,
        track,
        kind,
        price,
      }));
      const receipt: Receipt = {
        id: 'ORD-TEST' + String(orders.size + 1).padStart(2, '0'),
        date: today(),
        studentId: user.id,
        total: lines.reduce((sum, l) => sum + l.price, 0),
        lines,
      };
      orders.set(payload.requestId, receipt);
      records.orders.unshift({
        id: receipt.id,
        studentId: receipt.studentId,
        date: receipt.date,
        lines: lines.map((l) => ({ ...l, instructorId: '', royalty: 0 })),
      });
      bag = [];
      return Response.json(receipt, { status: 201 });
    }
    const order = /^(finance\/)?orders\/([^/]+)$/.exec(path);
    if (order && user) {
      const found = [...orders.values()].find((o) => o.id === order[2]);
      if (!found) return Response.json({ message: 'No order has this number.' }, { status: 404 });
      return Response.json(
        order[1]
          ? {
              ...found,
              studentName: 'Nour Hassan',
              lines: found.lines.map((l) => ({
                ...l,
                instructorName: 'Dina Sami',
                royaltyPercent: 12,
                royalty: l.price * 0.12,
              })),
            }
          : found,
      );
    }
    const report = /^finance\/reports\/(\d{4}-\d{2})(\/export|\/payroll)?$/.exec(path);
    if (report && user && user.role !== 'student') {
      const body = mockReport(records, report[1]);
      return Response.json(
        report[2] === '/payroll'
          ? { month: body.month, currency: body.currency, payroll: body.payroll }
          : body,
      );
    }
    const traced = /^finance\/payments\/(.+)$/.exec(path);
    if (traced && user && user.role !== 'student') {
      const invoice = records.invoices.find((i) => i.id === decodeURIComponent(traced[1]));
      if (!invoice?.paidOn)
        return Response.json(
          { message: 'No payment is recorded for this invoice.' },
          { status: 404 },
        );
      return Response.json({
        paymentId: 1,
        invoiceId: invoice.id,
        studentId: invoice.studentId,
        studentName: records.accounts.find((a) => a.id === invoice.studentId)?.name ?? '',
        track: invoice.track,
        label: invoice.label,
        installment: invoice.installment ?? null,
        amount: invoice.amount,
        invoiced: invoice.amount,
        issuedOn: invoice.issuedOn,
        dueOn: invoice.dueOn,
        paidOn: invoice.paidOn,
      });
    }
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
      if (user.role !== 'student') bag = [];
      return Response.json({ user });
    }
    if (path === 'logout') {
      user = null;
      bag = [];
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
