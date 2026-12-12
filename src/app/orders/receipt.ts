import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { money, Receipt as Order, total } from '../domain';
import { downloadFile } from '../download';
import { Feedback } from '../feedback';
import { RoyaltySlip } from '../print/royalty-slip';
import { Problem } from '../shared/problem';
import { afterPaint, Perf } from '../perf';
import { Store } from '../store';

/** One order number, two copies: the student's receipt with downloads, and Accounting's copy with royalties. */
@Component({
  imports: [DatePipe, RouterLink, RoyaltySlip, Problem],
  templateUrl: './receipt.html',
})
export class Receipt {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly perf = inject(Perf);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  private readonly id = toSignal(inject(ActivatedRoute).paramMap);
  protected readonly money = money;
  protected readonly order = signal<Order | null>(null);
  protected readonly error = signal<Error | null>(null);
  protected readonly staff = computed(() => this.store.canAccess('accountant', 'admin'));
  protected readonly royalties = computed(() =>
    total((this.order()?.lines ?? []).map((line) => line.royalty ?? 0)),
  );
  /** Accounting's selected sale line; its royalty slip unfolds beside the order. */
  protected readonly selected = signal<string | null>(null);
  protected readonly selectedLine = computed(() =>
    this.order()?.lines.find((line) => line.productId === this.selected()),
  );
  /**
   * The slip prints out of the printer only straight after a confirmed checkout, and never for
   * visitors who prefer reduced motion: they get the finished receipt at once.
   */
  protected readonly printing: boolean;

  constructor() {
    const id = this.id()?.get('id') ?? '';
    const state = inject(Router).currentNavigation()?.extras.state as
      { printed?: string } | undefined;
    const reduce =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.printing = state?.printed === id && !reduce;
    if (this.printing) this.feedback.printer();
    this.load();
  }

  protected load() {
    this.error.set(null);
    this.store.receipt(this.id()?.get('id') ?? '').then(
      (order) => {
        this.order.set(order);
        if (this.perf.running('checkout')) this.measureReceipt();
      },
      (error: Error) => {
        this.perf.cancel('checkout');
        this.error.set(error);
      },
    );
  }

  /** Phase 12: the receipt counts as visible once painted, after the print animation if it plays. */
  private measureReceipt() {
    this.perf.phase('checkout', 'receiptLoadedMs');
    afterNextRender(
      () => {
        const slip = this.host.nativeElement.querySelector<HTMLElement>('.paper-receipt');
        const animated = this.printing && !!slip && getComputedStyle(slip).animationName !== 'none';
        if (!animated) {
          void afterPaint().then(() => this.perf.end('checkout'));
          return;
        }
        this.perf.phase('checkout', 'animationStartMs');
        // `finished` also resolves when the animation already ended before this ran.
        void Promise.all(slip!.getAnimations().map((animation) => animation.finished))
          .then(() => this.perf.end('checkout'))
          .catch(() => this.perf.end('checkout'));
      },
      { injector: this.injector },
    );
  }

  select(productId: string) {
    this.selected.update((current) => (current === productId ? null : productId));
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
