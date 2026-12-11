import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  cohorts,
  installmentNumber,
  Invoice,
  invoiceStatus,
  money,
  nextDue,
  OrderLine,
  total,
} from '../domain';
import { downloadFile } from '../download';
import { Feedback } from '../feedback';
import { TrackArt } from '../print/track-art';
import { Store } from '../store';

/** One book on the shelf: a purchased product and the order that unlocked it. */
interface Book extends OrderLine {
  orderId: string;
  date: string;
}

@Component({
  imports: [RouterLink, DatePipe, TrackArt],
  templateUrl: './learning.html',
})
export class Learning {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  protected readonly ordersSelected = computed(() => this.params()?.get('view') === 'orders');
  /** Books from this order were just bought: they settle into place on arrival. */
  protected readonly arriving = computed(() => this.params()?.get('new') ?? '');
  protected readonly cohorts = cohorts;
  protected readonly money = money;
  protected readonly status = invoiceStatus;
  protected readonly number = installmentNumber;
  protected readonly next = computed(() => nextDue(this.store.invoices()));
  /** Invoices paid during this visit get the stamping animation once Laravel confirms them. */
  protected readonly justPaid = signal<ReadonlySet<string>>(new Set());
  protected readonly paid = computed(() =>
    total(
      this.store
        .invoices()
        .filter((row) => row.paidOn)
        .map((row) => row.amount),
    ),
  );
  protected readonly due = computed(() =>
    total(
      this.store
        .invoices()
        .filter((row) => !row.paidOn)
        .map((row) => row.amount),
    ),
  );

  /** Each enrollment's three installments as one strip of ticket stubs, in installment order. */
  protected readonly plans = computed(() =>
    this.store.enrollments().map((enrollment) => {
      const cohort = cohorts.find((c) => c.track === enrollment.track)!;
      const tickets = this.store
        .invoices()
        .filter((invoice) => invoice.track === enrollment.track && installmentNumber(invoice))
        .sort((a, b) => (installmentNumber(a) ?? 0) - (installmentNumber(b) ?? 0));
      return { ...enrollment, cohort, tickets };
    }),
  );
  /** Invoices Accounting issued outside a tuition plan. */
  protected readonly otherInvoices = computed(() =>
    this.store.invoices().filter((invoice) => !installmentNumber(invoice)),
  );

  /**
   * Every purchased product; a product bought twice is shelved once. The order that just arrived comes first,
   * so a repeat purchase still settles onto the shelf with its new order number.
   */
  protected readonly shelf = computed(() => {
    const books = new Map<string, Book>();
    const orders = this.store.orders();
    const arriving = orders.filter((order) => order.id === this.arriving());
    for (const order of [...arriving, ...orders])
      for (const line of order.lines)
        if (!books.has(line.productId))
          books.set(line.productId, { ...line, orderId: order.id, date: order.date });
    return [...books.values()];
  });

  pay(invoice: Invoice) {
    this.feedback.attempt(async () => {
      if (await this.store.payInvoice(invoice.id)) {
        this.justPaid.update((ids) => new Set(ids).add(invoice.id));
        const paidOn = this.store.invoices().find((i) => i.id === invoice.id)?.paidOn;
        const date = paidOn
          ? ' on ' + new DatePipe('en').transform(paidOn, 'mediumDate', 'UTC')
          : '';
        this.feedback.announce(`Payment confirmed for ${invoice.label}${date}. Stamped paid.`);
      }
    });
  }

  download(book: Book) {
    void this.feedback.attempt(async () => {
      const contents = await this.store.download(book.orderId, book.productId);
      downloadFile('codemart-' + book.productId + '.txt', contents, 'text/plain;charset=utf-8');
    });
  }
}
