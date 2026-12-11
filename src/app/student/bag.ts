import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Feedback } from '../feedback';
import { money } from '../domain';
import { Store } from '../store';

@Component({
  imports: [RouterLink],
  templateUrl: './bag.html',
})
export class Bag {
  protected readonly store = inject(Store);
  private readonly router = inject(Router);
  private readonly feedback = inject(Feedback);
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
    try {
      const receipt = await this.store.checkout();
      this.feedback.announce(`Order ${receipt.id} placed. Your downloads are ready.`);
      // The receipt page prints the slip only because this navigation carries the confirmed order.
      void this.router.navigate(['/orders', receipt.id], { state: { printed: receipt.id } });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Checkout failed.';
      this.failure.set(message);
      this.feedback.announce(message, 'error');
    } finally {
      this.placing.set(false);
    }
  }
}
