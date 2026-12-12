import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { afterPaint, Perf } from '../perf';
import { Router } from '@angular/router';
import {
  addMonths,
  BudgetEntry,
  FinanceReport,
  Invoice,
  LedgerEntry,
  LedgerSource,
  PaymentRecord,
  PayrollTerms,
  Product,
  Receipt,
  Track,
  kinds,
  money,
  monthLabel,
  monthOf,
  today,
  tracks,
} from '../domain';
import { downloadJSON } from '../download';
import { Feedback } from '../feedback';
import { Store } from '../store';
import { slideIn } from '../print/motion';
import { RoyaltySlip } from '../print/royalty-slip';
import { FinanceChart } from './chart';

type Section = 'Overview' | 'Ledger' | 'Student fees' | 'Payroll' | 'Catalog';
const sections: Section[] = ['Overview', 'Ledger', 'Student fees', 'Payroll'];
type PayrollRow = FinanceReport['payroll'][number];

/** The source record behind a ledger row, loaded when Accounting opens it. */
type Source =
  | { kind: 'sale'; entry: LedgerEntry; order: Receipt; line?: Receipt['lines'][number] }
  | { kind: 'payment'; entry: LedgerEntry; payment: PaymentRecord }
  | { kind: 'budget'; entry: LedgerEntry; budget: BudgetEntry }
  | { kind: 'payroll'; entry: LedgerEntry; pay: PayrollRow };

const emptyDepartments = (): FinanceReport['departments'] =>
  tracks.map((track) => ({
    track,
    fees: 0,
    sales: 0,
    otherIncome: 0,
    operatingExpenses: 0,
    payrollExpense: 0,
    income: 0,
    expenses: 0,
    balance: 0,
  }));

export const sourceNames: Record<LedgerSource, string> = {
  sale: 'Digital sale',
  payment: 'Tuition payment',
  income: 'Other income',
  expense: 'Operating expense',
  payroll: 'Instructor pay',
};

@Component({
  imports: [FormsModule, DatePipe, FinanceChart, RoyaltySlip],
  templateUrl: './office.html',
})
export class Office {
  protected readonly store = inject(Store);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  private readonly feedback = inject(Feedback);
  private readonly router = inject(Router);
  private readonly perf = inject(Perf);
  protected readonly section = signal<Section>('Overview');
  protected readonly menu = computed<Section[]>(() =>
    this.store.canAccess('admin') ? [...sections, 'Catalog'] : sections,
  );
  protected readonly month = signal(monthOf(today()));
  /** Which way the month slides in: later months from the right. */
  protected readonly monthDirection = signal<'forward' | 'back'>('forward');
  /** The month's report from Laravel; null while it loads. */
  protected readonly report = signal<FinanceReport | null>(null);
  protected readonly reportError = signal('');
  private readonly reload = signal(0);
  protected readonly departments = computed(() => this.report()?.departments ?? emptyDepartments());
  protected readonly tracks = tracks;
  protected readonly kinds = kinds;
  protected readonly money = money;
  protected readonly monthLabel = monthLabel;
  protected readonly sourceNames = sourceNames;
  protected readonly totalIncome = computed(() => this.report()?.totals.income ?? 0);
  protected readonly totalExpense = computed(() => this.report()?.totals.expenses ?? 0);
  protected readonly balance = computed(() => this.report()?.totals.balance ?? 0);
  protected readonly ledgerTrack = signal<Track | 'All'>('All');
  protected readonly ledgerSource = signal<LedgerSource | 'all'>('all');
  protected readonly ledger = computed(() =>
    (this.report()?.ledger ?? []).filter(
      (entry) =>
        (this.ledgerTrack() === 'All' || entry.track === this.ledgerTrack()) &&
        (this.ledgerSource() === 'all' || entry.source === this.ledgerSource()),
    ),
  );
  protected readonly ledgerTotal = computed(
    () =>
      this.ledger().reduce(
        (sum, entry) =>
          sum +
          Math.round(entry.amount * 100) * (['expense', 'payroll'].includes(entry.source) ? -1 : 1),
        0,
      ) / 100,
  );
  protected readonly opened = signal<string | null>(null);
  protected readonly source = signal<Source | null>(null);
  protected readonly sourceError = signal('');
  protected readonly students = computed(() =>
    this.store.people().filter((account) => account.role === 'student'),
  );
  protected readonly feeFilter = signal('all');
  protected readonly fees = computed(() => {
    const filter = this.feeFilter();
    return this.store
      .invoices()
      .filter((row) => filter === 'all' || (filter === 'paid' ? !!row.paidOn : !row.paidOn));
  });
  protected readonly budget = signal<BudgetEntry | null>(null);
  protected readonly invoice = signal<Pick<
    Invoice,
    'studentId' | 'track' | 'label' | 'amount' | 'dueOn'
  > | null>(null);
  protected readonly payroll = signal<PayrollTerms | null>(null);
  protected readonly product = signal<Product | null>(null);

  constructor() {
    // Reload whenever the month changes or a write may have changed the month's figures.
    effect(() => {
      const month = this.month();
      this.reload();
      this.reportError.set('');
      this.store.financeReport(month).then(
        (report) => {
          if (this.month() !== month) return;
          this.report.set(report);
          // Phase 12: Finance opening → monthly totals visible.
          if (this.perf.running('finance')) {
            this.perf.phase('finance', 'apiMs');
            afterNextRender(() => void afterPaint().then(() => this.perf.end('finance')), {
              injector: this.injector,
            });
          }
        },
        (error: Error) => {
          if (this.month() === month) this.reportError.set(error.message);
        },
      );
    });
  }

  protected refreshReport() {
    this.reload.update((n) => n + 1);
  }

  protected orderNumber = '';
  openOrder() {
    const id = this.orderNumber.trim().toUpperCase();
    if (id) void this.router.navigate(['/orders', id]);
  }

  select(section: Section) {
    this.section.set(section);
  }

  setMonth(value: string) {
    if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return;
    if (value === this.month()) return;
    this.monthDirection.set(value > this.month() ? 'forward' : 'back');
    this.report.set(null); // Never show last month's figures under the new month's heading.
    this.month.set(value);
    this.closeSource();
    afterNextRender(
      () =>
        slideIn(this.host.nativeElement.querySelectorAll('.month-slide'), this.monthDirection()),
      { injector: this.injector },
    );
    this.payroll.set(null);
    this.budget.set(null);
  }

  stepMonth(by: 1 | -1) {
    this.setMonth(monthOf(addMonths(this.month() + '-01', by)));
  }

  /** From an Overview total to the ledger rows that make it up. */
  showSources(track: Track, source: LedgerSource | 'all' = 'all') {
    this.ledgerTrack.set(track);
    this.ledgerSource.set(source);
    this.section.set('Ledger');
  }

  closeSource() {
    this.opened.set(null);
    this.source.set(null);
    this.sourceError.set('');
  }

  /** Opens the sale, payment, budget entry or payroll line behind a ledger row. */
  async openSource(entry: LedgerEntry) {
    if (this.opened() === entry.id) return this.closeSource();
    this.opened.set(entry.id);
    this.source.set(null);
    this.sourceError.set('');
    try {
      let found: Source | null = null;
      if (entry.source === 'sale') {
        const order = await this.store.receipt(entry.ref);
        found = {
          kind: 'sale',
          entry,
          order,
          line: order.lines.find((l) => l.productId === entry.productId),
        };
      } else if (entry.source === 'payment') {
        found = { kind: 'payment', entry, payment: await this.store.paymentRecord(entry.ref) };
      } else if (entry.source === 'payroll') {
        const pay = this.report()?.payroll.find((row) => row.id === entry.ref);
        if (pay) found = { kind: 'payroll', entry, pay };
      } else {
        const budget = this.report()?.budgetEntries.find((row) => row.id === entry.ref);
        if (budget) found = { kind: 'budget', entry, budget };
      }
      if (this.opened() !== entry.id) return;
      if (!found) throw new Error('This record is no longer in the month’s report.');
      this.source.set(found);
    } catch (error) {
      if (this.opened() === entry.id)
        this.sourceError.set(
          error instanceof Error ? error.message : 'The record could not be opened.',
        );
    }
  }

  studentName(id: string) {
    return this.students().find((person) => person.id === id)?.name ?? 'Unknown student';
  }

  newBudget() {
    const date = this.month() === monthOf(today()) ? today() : `${this.month()}-01`;
    this.budget.set({ id: '', date, track: 'Web', type: 'Expense', label: '', amount: 0 });
  }

  editBudget(entry: BudgetEntry) {
    this.budget.set({ ...entry });
  }
  saveBudget() {
    this.feedback.attempt(async () => {
      const value = this.budget();
      if (!value) return;
      await this.store.saveBudget(value);
      this.setMonth(monthOf(value.date));
      this.refreshReport();
      this.feedback.announce('Budget entry saved.');
    });
  }

  deleteBudget(entry: BudgetEntry) {
    if (!window.confirm(`Remove “${entry.label}” from the budget?`)) return;
    this.feedback.attempt(async () => {
      await this.store.deleteBudget(entry.id);
      this.refreshReport();
      if (this.budget()?.id === entry.id) this.budget.set(null);
      this.feedback.announce('Budget entry removed.');
    });
  }

  newInvoice() {
    const student = this.students()[0];
    this.invoice.set({
      studentId: student?.id ?? '',
      track: student?.track ?? 'Web',
      label: '',
      amount: 0,
      dueOn: today(),
    });
  }

  saveInvoice() {
    this.feedback.attempt(async () => {
      const value = this.invoice();
      if (!value) return;
      await this.store.createInvoice(value);
      this.invoice.set(null);
      this.feeFilter.set('all');
      this.feedback.announce('Invoice issued.');
    });
  }

  markPaid(id: string) {
    this.feedback.attempt(async () => {
      if (await this.store.payInvoice(id)) this.feedback.announce(`Payment marked for ${id}.`);
      this.refreshReport();
    });
  }

  editPayroll(row: PayrollRow) {
    const { id, salary, allowances, deductions } = row;
    this.payroll.set({ month: this.month(), instructorId: id, salary, allowances, deductions });
  }

  savePayroll() {
    this.feedback.attempt(async () => {
      const value = this.payroll();
      if (!value) return;
      await this.store.savePayroll(value);
      this.refreshReport();
      this.payroll.set(null);
      this.feedback.announce('Payroll terms saved for this month.');
    });
  }

  newProduct() {
    this.product.set({
      id: '',
      name: '',
      description: '',
      price: 0,
      track: 'Web',
      kind: 'Course',
      instructorId: '',
      active: true,
    });
  }

  editProduct(product: Product) {
    this.product.set({ ...product });
  }
  saveProduct() {
    this.feedback.attempt(async () => {
      const value = this.product();
      if (!value) return;
      await this.store.saveProduct(value);
      this.product.set(null);
      this.feedback.announce('Product saved.');
    });
  }

  /** Downloads Laravel's export, so the file holds exactly the figures the server calculated. */
  exportReport(onlyPayroll = false) {
    const month = this.month();
    void this.feedback.attempt(async () => {
      const data = await this.store.financeExport(month, onlyPayroll);
      downloadJSON(`codemart-${onlyPayroll ? 'payroll' : 'finance'}-${month}.json`, data);
      this.feedback.announce('JSON report downloaded.');
    });
  }
}
