import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Cohort, CohortDetail, cohorts, money, Track } from '../domain';
import { Store } from '../store';
import { Feedback } from '../feedback';

@Component({
  imports: [RouterLink, DatePipe],
  templateUrl: './cohorts.html',
})
export class Cohorts implements OnInit {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly route = inject(ActivatedRoute);
  protected readonly money = money;
  // Start from the bundled copy so the page renders at once; Laravel's list replaces it.
  protected readonly cohorts = signal<Cohort[]>(
    cohorts.map((c) => ({ ...c, installments: [c.price / 3, c.price / 3, c.price / 3] })),
  );
  protected readonly details = signal<Partial<Record<Track, CohortDetail>>>({});
  protected readonly enrolling = signal<Track | null>(null);
  protected get selected() {
    return this.route.snapshot.queryParamMap.get('track') || this.store.preferredTrack();
  }

  ngOnInit() {
    this.store.listCohorts().then(
      (list) => this.cohorts.set(list),
      () => this.feedback.announce('Live cohort details are unavailable right now.', 'error'),
    );
  }

  enrolled(track: string) {
    return this.store.enrollments().some((row) => row.track === track);
  }

  /** Same-amount installments read as "EGP 4,000 × 3"; uneven ones list each amount. */
  split(cohort: Cohort) {
    const [first, ...rest] = cohort.installments;
    return rest.every((amount) => amount === first)
      ? `${money(first)} × 3`
      : cohort.installments.map(money).join(' + ');
  }

  toggleSchedule(track: Track) {
    if (this.details()[track]) {
      this.details.update(({ [track]: _, ...rest }) => rest);
      return;
    }
    void this.feedback.attempt(async () => {
      const detail = await this.store.cohort(track);
      this.details.update((all) => ({ ...all, [track]: detail }));
    });
  }

  enroll(cohort: Cohort) {
    if (this.enrolling()) return;
    this.enrolling.set(cohort.track);
    void this.feedback
      .attempt(async () => {
        await this.store.enroll(cohort.track);
        this.store.rememberTrack(cohort.track);
        this.feedback.announce(`You joined ${cohort.name}. Your three invoices are ready.`);
      })
      .finally(() => this.enrolling.set(null));
  }
}
