import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  cohorts,
  invoiceStatus,
  money,
  nextDue,
  Order,
  OrderLine,
  sumOrder,
  total,
} from '../domain';
import { downloadFile } from '../download';
import { Feedback } from '../feedback';
import { Store } from '../store';

@Component({
  imports: [RouterLink, DatePipe],
  templateUrl: './learning.html',
})
export class Learning {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  protected readonly ordersSelected = computed(() => this.params()?.get('view') === 'orders');
  protected readonly cohorts = cohorts;
  protected readonly money = money;
  protected readonly sumOrder = sumOrder;
  protected readonly status = invoiceStatus;
  protected readonly next = computed(() => nextDue(this.store.invoices()));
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

  pay(id: string) {
    this.feedback.attempt(async () => {
      if (await this.store.payInvoice(id))
        this.feedback.announce(`Demo payment recorded for ${id}.`);
    });
  }

  download(order: Order, line: OrderLine) {
    void this.feedback.attempt(async () => {
      const contents = await this.store.download(order.id, line.productId);
      downloadFile('codemart-' + line.productId + '.txt', contents, 'text/plain;charset=utf-8');
    });
  }
}
