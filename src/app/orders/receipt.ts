import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { money, Receipt as Order, total } from '../domain';
import { downloadFile } from '../download';
import { Feedback } from '../feedback';
import { Store } from '../store';

/** One order number, two copies: the student's receipt with downloads, and Accounting's copy with royalties. */
@Component({
  imports: [DatePipe, RouterLink],
  templateUrl: './receipt.html',
})
export class Receipt {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly id = toSignal(inject(ActivatedRoute).paramMap);
  protected readonly money = money;
  protected readonly order = signal<Order | null>(null);
  protected readonly error = signal('');
  protected readonly staff = computed(() => this.store.canAccess('accountant', 'admin'));
  protected readonly royalties = computed(() =>
    total((this.order()?.lines ?? []).map((line) => line.royalty ?? 0)),
  );

  constructor() {
    const id = this.id()?.get('id') ?? '';
    this.store.receipt(id).then(
      (order) => this.order.set(order),
      (error: Error) => this.error.set(error.message),
    );
  }

  download(productId: string) {
    const order = this.order();
    if (!order) return;
    void this.feedback.attempt(async () => {
      const contents = await this.store.download(order.id, productId);
      downloadFile('codemart-' + productId + '.txt', contents, 'text/plain;charset=utf-8');
    });
  }
}
