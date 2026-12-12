import {
  afterNextRender,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { kinds, money, Track, tracks } from '../domain';
import { Jacket } from '../print/jacket';
import { slideIn } from '../print/motion';
import { TrackArt } from '../print/track-art';
import { afterPaint, Perf } from '../perf';
import { Store } from '../store';

type Filter = Track | 'All';

@Component({
  imports: [FormsModule, Jacket, TrackArt],
  templateUrl: './catalog.html',
})
export class Catalog {
  protected readonly store = inject(Store);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  protected readonly tracks = tracks;
  protected readonly filters: Filter[] = ['All', ...tracks];
  protected readonly kinds = kinds;
  protected readonly money = money;
  private readonly linkedTrack = inject(ActivatedRoute).snapshot.queryParamMap.get('track');
  protected readonly trackFilter = signal<Filter>(
    tracks.find((t) => t === this.linkedTrack) ?? this.store.preferredTrack() ?? 'All',
  );
  /** Which way the new collection slides in: from the right when moving to a later track. */
  protected readonly direction = signal<'forward' | 'back'>('forward');
  protected readonly kindFilter = signal('All');
  protected readonly search = signal('');
  private readonly row = viewChild<ElementRef<HTMLElement>>('row');
  protected readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.store
      .products()
      .filter(
        (product) =>
          (this.trackFilter() === 'All' || this.trackFilter() === product.track) &&
          (this.kindFilter() === 'All' || this.kindFilter() === product.kind) &&
          (!query ||
            [product.name, product.description, product.track, product.kind, product.instructorName]
              .join(' ')
              .toLowerCase()
              .includes(query)),
      );
  });

  constructor() {
    // Phase 12: catalog opening → product cards visible.
    const perf = inject(Perf);
    if (!perf.running('catalog')) return;
    const watch = effect(() => {
      if (!this.store.products().length) return;
      watch.destroy();
      afterNextRender(
        () =>
          void afterPaint().then(() => {
            if (this.host.nativeElement.querySelector('app-jacket, .track-empty'))
              perf.end('catalog');
          }),
        { injector: this.injector },
      );
    });
  }

  selectTrack(next: Filter) {
    const order = this.filters;
    this.direction.set(
      order.indexOf(next) >= order.indexOf(this.trackFilter()) ? 'forward' : 'back',
    );
    this.trackFilter.set(next);
    // The existing last-selected-track cookie lets the catalog reopen on the same collection.
    this.store.rememberTrack(next === 'All' ? null : next);
    this.row()?.nativeElement.scrollTo?.({ left: 0 });
    // Slide the selected collection into place while the track switch stays where it is.
    afterNextRender(
      () =>
        slideIn(this.host.nativeElement.querySelectorAll('.collection-slide'), this.direction()),
      { injector: this.injector },
    );
  }

  showEverything() {
    this.search.set('');
    this.kindFilter.set('All');
    this.selectTrack('All');
  }

  /** Mobile previous/next controls move the swipeable row by one jacket. */
  step(by: 1 | -1) {
    const row = this.row()?.nativeElement;
    const card = row?.querySelector<HTMLElement>('app-jacket');
    if (!row || !card) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollBy({ left: by * (card.offsetWidth + 14), behavior: reduce ? 'auto' : 'smooth' });
  }
}
