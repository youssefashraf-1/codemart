import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Product as Item } from '../domain';
import { Jacket } from '../print/jacket';
import { Store } from '../store';

@Component({
  imports: [RouterLink, Jacket],
  templateUrl: './product.html',
})
export class Product {
  protected readonly store = inject(Store);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap);
  protected readonly item = signal<Item | null>(null);
  protected readonly error = signal('');

  constructor() {
    this.store.product(this.params()?.get('id') ?? '').then(
      (item) => this.item.set(item),
      (error: Error) => this.error.set(error.message),
    );
  }
}
