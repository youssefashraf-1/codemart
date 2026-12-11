import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { money, Product as Item } from '../domain';
import { Feedback } from '../feedback';
import { Store } from '../store';

@Component({
  imports: [RouterLink],
  templateUrl: './product.html',
})
export class Product {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap);
  protected readonly money = money;
  protected readonly item = signal<Item | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    this.store.product(this.params()?.get('id') ?? '').then(
      (item) => this.item.set(item),
      (error: Error) => this.error.set(error.message),
    );
  }

  inBag(id: string) {
    return this.store.cart().some((product) => product.id === id);
  }

  toggle(item: Item) {
    if (this.busy()) return;
    this.busy.set(true);
    void this.feedback
      .attempt(async () => {
        const added = await this.store.toggleCart(item.id);
        this.feedback.announce(`${item.name} ${added ? 'added to' : 'removed from'} your bag.`);
      })
      .finally(() => this.busy.set(false));
  }
}
