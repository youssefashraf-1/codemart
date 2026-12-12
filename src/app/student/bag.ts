import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Feedback } from '../feedback';
import { money } from '../domain';
import { Perf } from '../perf';
import { ApiError, Store } from '../store';

@Component({
  imports: [RouterLink],
  templateUrl: './bag.html',
})
export class Bag {
  protected readonly store = inject(Store);
  private readonly router = inject(Router);
  private readonly feedback = inject(Feedback);
  private readonly perf = inject(Perf);
  protected readonly money = money;
  protected readonly placing = signal(false);
  protected readonly failure = signal('');

  remove(id: string, name: string) {
    void this.feedback.attempt(async () => {
      await this.store.toggleCart(id);
      this.feedback.announce(`${name} removed from your bag.`);
    });
  }

  /** The button locks while Laravel works; a failure keeps the bag and offers a retry with the same checkout key. */
  async checkout() {
    if (this.placing()) return;
    this.placing.set(true);
    this.failure.set('');
    // Phase 12: checkout submission → confirmed receipt visible (ended on the receipt page).
    this.perf.start('checkout');
    try {
      const receipt = await this.store.checkout();
      this.perf.phase('checkout', 'apiMs');
      this.feedback.announce(`Order ${receipt.id} placed. Your downloads are ready.`);
      // The receipt page prints the slip only because this navigation carries the confirmed order.
      void this.router.navigate(['/orders', receipt.id], { state: { printed: receipt.id } });
    } catch (error) {
      this.perf.cancel('checkout'); // a failed attempt shows no receipt, so it is not a timing
      // An ended session has its own notice: the bag was in that session, so it is not "unchanged".
      if (error instanceof ApiError && [401, 419].includes(error.status)) return;
      const message = error instanceof Error ? error.message : 'Checkout failed.';
      this.failure.set(message);
      this.feedback.announce(message, 'error');
    } finally {
      this.placing.set(false);
    }
  }
}
