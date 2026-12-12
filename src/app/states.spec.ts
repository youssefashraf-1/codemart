import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { routes } from './app.routes';
import { demoPassword } from './domain';
import { describe as describeFailure } from './feedback';
import { Receipt } from './orders/receipt';
import { NotFound } from './public/not-found';
import { Bag } from './student/bag';
import { Product } from './public/product';
import { ApiError, Store, storageKeys } from './store';
import { api, isolateStorage, mockSessionApi } from './testing';

async function settle(fixture: { detectChanges(): void }, done: () => boolean) {
  for (let i = 0; i < 50 && !done(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
  }
}

function clearTrackCookie() {
  document.cookie = storageKeys.track + '=; Max-Age=0';
}

describe('CodeMart loading, error and not-found states', () => {
  let restore: () => void;
  let store: Store;

  beforeEach(() => {
    restore = isolateStorage();
    clearTrackCookie();
    mockSessionApi();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    store = TestBed.inject(Store);
  });

  afterEach(() => {
    clearTrackCookie();
    restore();
  });

  function open<T>(component: Type<T>, id: string) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
        { provide: Store, useValue: store },
      ],
    });
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  }

  it('reports the HTTP status of a failed request, and 0 when Laravel is unreachable', async () => {
    const missing = await store.product('no-such-course').catch((e: unknown) => e);
    expect(missing).toEqual(jasmine.any(ApiError));
    expect((missing as ApiError).status).toBe(404);
    expect((missing as ApiError).retryable).toBeFalse();
    api.offline = true;
    const offline = await store.product('angular').catch((e: unknown) => e);
    expect((offline as ApiError).status).toBe(0);
    expect((offline as ApiError).retryable).toBeTrue();
  });

  it('names permission, session and connection problems in action messages', () => {
    expect(describeFailure(new ApiError('Forbidden', 403))).toContain(
      'This page is not available to your account.',
    );
    expect(describeFailure(new ApiError('Unauthenticated.', 401))).toContain(
      'Your session has ended.',
    );
    expect(describeFailure(new ApiError('No route', 0))).toContain('Connection lost.');
    // Validation messages already say what to fix.
    expect(describeFailure(new ApiError('The email has already been taken.', 422))).toBe(
      'The email has already been taken.',
    );
  });

  it('shows a missing product without a pointless retry', async () => {
    const { fixture, page } = open(Product, 'no-such-course');
    expect(page.textContent).toContain('Loading product');
    await settle(fixture, () => !!page.querySelector('app-problem'));
    expect(page.querySelector('[role=alert] h1')?.textContent).toContain(
      'This product was not found.',
    );
    expect(page.textContent).not.toContain('Try again');
    expect(page.querySelector('a[href="/store"]')).not.toBeNull();
  });

  it("does not open another student's receipt", async () => {
    await store.login('student', demoPassword);
    const { fixture, page } = open(Receipt, 'CM-NOT-YOURS');
    await settle(fixture, () => !!page.querySelector('app-problem'));
    expect(page.textContent).toContain('This order was not found.');
    expect(page.textContent).not.toContain('Download');
  });

  it('offers a retry after a dropped connection and recovers', async () => {
    api.offline = true;
    const { fixture, page } = open(Product, 'angular');
    await settle(fixture, () => !!page.querySelector('app-problem'));
    expect(page.textContent).toContain('Connection lost.');
    api.offline = false;
    const retry = [...page.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Try again'),
    );
    retry!.click();
    await settle(
      fixture,
      () => !page.querySelector('app-problem') && !!page.querySelector('.jacket-detail'),
    );
    expect(page.querySelector('.jacket-detail')).not.toBeNull();
  });

  it('routes an unknown URL to a page-not-found screen with ways back', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/no/such/page');
    expect(router.url).toBe('/no/such/page'); // no silent redirect home
    const fixture = TestBed.createComponent(NotFound);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('h1')?.textContent).toContain('This page is not on the wall.');
    expect(page.textContent).toContain('/no/such/page');
    expect(page.querySelector('a[href="/store"]')).not.toBeNull();
    expect(page.querySelector('a[href="/cohorts"]')).not.toBeNull();
  });

  it('picks up the track cookie Laravel sets on the first signed-in visit', async () => {
    expect(store.preferredTrack()).toBeNull();
    // Laravel answers the sign-in with Set-Cookie: codemart_track=Web.
    document.cookie = storageKeys.track + '=Web; Path=/';
    await store.login('student', demoPassword);
    expect(store.preferredTrack()).toBe('Web');
  });

  it('tells a student their session ended at checkout and offers to sign in again', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    const { fixture, page } = open(Bag, '');
    api.expireSession = true;
    page.querySelector<HTMLButtonElement>('button.button.ink[aria-busy]')!.click();
    await settle(fixture, () => !!page.querySelector('.session-ended'));
    expect(page.querySelector('.session-ended')?.textContent).toContain('Your session has ended');
    expect(page.querySelector('.session-ended a')?.getAttribute('href')).toBe('/login?next=%2Fbag');
    expect(page.textContent).not.toContain('Your bag is unchanged');
  });
});
