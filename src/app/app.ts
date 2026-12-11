import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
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
