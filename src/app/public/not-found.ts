import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

/** Shown for any URL CodeMart does not know, with the ways back into the shop. */
@Component({
  imports: [RouterLink],
  template: `
    <div class="shell page">
      <section class="empty not-found" aria-labelledby="not-found-title">
        <p class="eyebrow">Error 404</p>
        <h1 id="not-found-title">This page is not on the wall.</h1>
        <p>
          CodeMart has no page at <code>{{ path }}</code>. The link may be mistyped, or the page has
          moved.
        </p>
        <nav class="problem-actions" aria-label="Ways back">
          <a class="button ink" routerLink="/">Home</a>
          <a class="button light" routerLink="/store">Digital store</a>
          <a class="button light" routerLink="/cohorts">Cohorts</a>
        </nav>
      </section>
    </div>
  `,
})
export class NotFound {
  protected readonly path = inject(Router).url;
}
