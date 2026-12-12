import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { cohorts, money, Track } from '../domain';
import { Jacket } from '../print/jacket';
import { TrackArt } from '../print/track-art';
import { Store } from '../store';

/** The landing page: a poster wall with one oversized poster per track. Opening a poster reveals its collection. */
@Component({
  imports: [RouterLink, Jacket, TrackArt],
  templateUrl: './home.html',
})
export class Home {
  protected readonly store = inject(Store);
  protected readonly cohorts = cohorts;
  protected readonly money = money;
  protected readonly selected = signal<Track | null>(null);
  protected readonly cohort = computed(() => cohorts.find((c) => c.track === this.selected()));
  protected readonly collection = computed(() =>
    this.store.products().filter((product) => product.track === this.selected()),
  );

  /** Opening a poster also remembers the track for the catalog, using the existing track cookie. */
  choose(track: Track) {
    const next = this.selected() === track ? null : track;
    this.selected.set(next);
    if (next) this.store.rememberTrack(next);
  }
}
