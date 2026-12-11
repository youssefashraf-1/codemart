import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Feedback } from '../feedback';
import { kinds, money, Product, tracks } from '../domain';
import { Store } from '../store';

@Component({
  imports: [FormsModule, RouterLink],
  templateUrl: './catalog.html',
})
export class Catalog {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  protected readonly tracks = tracks;
  protected readonly kinds = kinds;
  protected readonly money = money;
  private readonly linkedTrack = inject(ActivatedRoute).snapshot.queryParamMap.get('track');
  protected readonly trackFilter = signal<string>(
    tracks.find((t) => t === this.linkedTrack) ?? this.store.preferredTrack() ?? 'All',
  );
  protected readonly kindFilter = signal('All');
  protected readonly search = signal('');
  protected readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.store
      .products()
      .filter(
        (product) =>
          (this.trackFilter() === 'All' || this.trackFilter() === product.track) &&
          (this.kindFilter() === 'All' || this.kindFilter() === product.kind) &&
          (!query ||
            [product.name, product.description, product.track, product.kind]
              .join(' ')
              .toLowerCase()
              .includes(query)),
      );
  });

  inBag(id: string) {
    return this.store.cart().some((product) => product.id === id);
  }
  protected readonly busy = signal<string | null>(null);
  toggle(product: Product) {
    if (this.busy()) return;
    this.busy.set(product.id);
    void this.feedback
      .attempt(async () => {
        const added = await this.store.toggleCart(product.id);
        this.feedback.announce(`${product.name} ${added ? 'added to' : 'removed from'} your bag.`);
      })
      .finally(() => this.busy.set(null));
  }
}
