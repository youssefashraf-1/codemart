import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, Product } from '../domain';
import { Feedback } from '../feedback';
import { Store } from '../store';
import { TrackArt } from './track-art';

/**
 * A course jacket: the front cover shows title, instructor and price; the reverse holds the summary and
 * the purchase action. Click, tap, Enter or Space on the cover opens it. With `spread`, both sides lie
 * flat next to each other (the product page), so nothing needs to flip.
 */
@Component({
  selector: 'app-jacket',
  imports: [RouterLink, TrackArt],
  host: {
    class: 'jacket',
    '[attr.data-track]': 'product().track',
    '[class.open]': 'open()',
    '[class.spread]': 'spread()',
  },
  template: `
    <div class="jacket-inner">
      <div class="jacket-face jacket-front" [inert]="open() && !spread()">
        <app-track-art [track]="product().track" />
        <div class="jacket-cover">
          <p class="eyebrow">{{ product().track }} · {{ product().kind }}</p>
          <h2 class="jacket-title">{{ product().name }}</h2>
          @if (product().instructorName) {
            <p class="jacket-instructor">By {{ product().instructorName }}</p>
          }
          <p class="jacket-price price">{{ money(product().price) }}</p>
        </div>
        @if (!spread()) {
          <button
            #front
            type="button"
            class="jacket-flip"
            [attr.aria-expanded]="open()"
            (click)="toggle()"
          >
            <span class="visually-hidden">Open the jacket for {{ product().name }}</span>
            <span aria-hidden="true">Open jacket ↻</span>
          </button>
        }
      </div>
      <div
        class="jacket-face jacket-back"
        [inert]="!open() && !spread()"
        [attr.aria-hidden]="!open() && !spread() ? 'true' : null"
      >
        <p class="eyebrow">Inside the jacket</p>
        <h3 class="jacket-back-title" #backTitle tabindex="-1">{{ product().name }}</h3>
        <p class="jacket-summary">{{ product().description }}</p>
        <dl class="jacket-facts">
          <div>
            <dt>Track</dt>
            <dd>{{ product().track }}</dd>
          </div>
          <div>
            <dt>Format</dt>
            <dd>{{ product().kind }}</dd>
          </div>
          @if (product().instructorName) {
            <div>
              <dt>Instructor</dt>
              <dd>{{ product().instructorName }}</dd>
            </div>
          }
        </dl>
        <div class="jacket-actions">
          <strong class="price">{{ money(product().price) }}</strong>
          @if (canShop()) {
            <button
              type="button"
              class="button small"
              [class.ink]="!inBag()"
              [class.light]="inBag()"
              [disabled]="busy()"
              [attr.aria-label]="
                (inBag() ? 'Remove ' : 'Add ') +
                product().name +
                (inBag() ? ' from bag' : ' to bag')
              "
              (click)="toggleBag()"
            >
              {{ inBag() ? 'Remove from bag' : 'Add to bag' }}
            </button>
          }
          @if (spread()) {
            @if (inBag()) {
              <a class="button ink small" routerLink="/bag"
                >Go to bag <span aria-hidden="true">↗</span></a
              >
            }
          } @else {
            <a class="jacket-link" [routerLink]="['/store', product().id]">Details</a>
            <button type="button" class="jacket-close" (click)="toggle()">
              <span aria-hidden="true">↺</span> Close jacket
            </button>
          }
        </div>
      </div>
    </div>
  `,
})
export class Jacket {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly injector = inject(Injector);
  readonly product = input.required<Product>();
  readonly spread = input(false);
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly money = money;
  private readonly front = viewChild<ElementRef<HTMLButtonElement>>('front');
  private readonly backTitle = viewChild<ElementRef<HTMLElement>>('backTitle');
  protected readonly canShop = computed(
    () => !this.store.user() || this.store.canAccess('student'),
  );
  protected readonly inBag = computed(() =>
    this.store.cart().some((p) => p.id === this.product().id),
  );

  toggle() {
    const opening = !this.open();
    this.open.set(opening);
    // Keep keyboard focus on the visible side once the hidden side has become inert.
    afterNextRender(() => (opening ? this.backTitle() : this.front())?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  toggleBag() {
    if (this.busy()) return;
    const item = this.product();
    this.busy.set(true);
    void this.feedback
      .attempt(async () => {
        const added = await this.store.toggleCart(item.id);
        this.feedback.announce(`${item.name} ${added ? 'added to' : 'removed from'} your bag.`);
      })
      .finally(() => this.busy.set(false));
  }
}
