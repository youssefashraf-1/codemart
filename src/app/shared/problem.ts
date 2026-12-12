import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError } from '../store';
import { explain } from './explain';

/** A full-page explanation of a failed load, with a retry for temporary failures. */
@Component({
  selector: 'app-problem',
  imports: [RouterLink],
  template: `
    <section class="empty problem" role="alert" [attr.data-status]="status()">
      <h1>{{ explanation().title }}</h1>
      <p>{{ error().message }}</p>
      <p class="muted">{{ explanation().hint }}</p>
      <div class="problem-actions">
        @if (canRetry()) {
          <button type="button" class="button ink" (click)="retry.emit()">Try again</button>
        }
        @if (signIn()) {
          <a class="button ink" routerLink="/login">Sign in</a>
        }
        <a class="button light" [routerLink]="backLink()">{{ backLabel() }}</a>
      </div>
    </section>
  `,
})
export class Problem {
  readonly error = input.required<Error>();
  /** What the page was loading, for the not-found title, e.g. "This order". */
  readonly missing = input('This record');
  readonly backLink = input('/');
  readonly backLabel = input('Back to CodeMart');
  readonly retry = output();

  protected readonly status = computed(() => {
    const error = this.error();
    return error instanceof ApiError ? error.status : null;
  });
  protected readonly explanation = computed(() => explain(this.error(), this.missing()));
  protected readonly canRetry = computed(() => {
    const error = this.error();
    return !(error instanceof ApiError) || error.retryable;
  });
  protected readonly signIn = computed(() => [401, 419].includes(this.status() ?? -1));
}
