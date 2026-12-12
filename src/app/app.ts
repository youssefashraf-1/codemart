import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import {
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { Journey, Perf } from './perf';
import { Assistant } from './assistant/assistant';
import { Feedback } from './feedback';
import { Store } from './store';

@Component({
  selector: 'app-root',
  imports: [Assistant, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(Store);
  protected readonly feedback = inject(Feedback);
  private readonly router = inject(Router);

  protected readonly apiStatus = signal('Checking API…');

  constructor() {
    // Phase 12: a catalog or Finance journey starts when the visitor navigates there. On the
    // first navigation it starts at the page load itself, so a cold open is measured in full.
    const perf = inject(Perf);
    effect(() => perf.identify(this.store.user()));
    const journeys: Record<string, Journey> = { '/store': 'catalog', '/office': 'finance' };
    this.router.events.subscribe((event) => {
      if (!(event instanceof NavigationStart)) return;
      const journey = journeys[event.url.split(/[?#]/)[0]];
      if (journey) perf.start(journey, event.id === 1 ? 0 : performance.now());
    });
    inject(HttpClient)
      .get<{ service: string; status: string }>('/api/health')
      .subscribe({
        next: (health) =>
          this.apiStatus.set(
            health?.service === 'codemart' && health.status === 'ok'
              ? 'API connected'
              : 'API unavailable',
          ),
        error: () => this.apiStatus.set('API unavailable'),
      });
  }

  skip(event: Event) {
    event.preventDefault();
    document.getElementById('main')?.focus();
  }

  logout() {
    void this.feedback.attempt(async () => {
      await this.store.logout();
      await this.router.navigate(['/']);
      this.feedback.announce('You signed out.');
    });
  }
}
