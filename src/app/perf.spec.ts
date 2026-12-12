import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { routes } from './app.routes';
import { demoPassword } from './domain';
import { Receipt } from './orders/receipt';
import { logRocketOptions, Perf } from './perf';
import { Catalog } from './public/catalog';
import { Store } from './store';
import { isolateStorage, mockSessionApi } from './testing';

async function until(done: () => boolean, fixture?: { detectChanges(): void }) {
  for (let i = 0; i < 100 && !done(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture?.detectChanges();
  }
}

describe('Phase 12 journey timings', () => {
  let restore: () => void;
  let perf: Perf;
  let store: Store;

  beforeEach(() => {
    restore = isolateStorage();
    mockSessionApi();
    window.codemartTimings = [];
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    perf = TestBed.inject(Perf);
    store = TestBed.inject(Store);
  });
  afterEach(() => restore());

  function open<T>(component: Type<T>, id = '') {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ id })),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
        { provide: Store, useValue: store },
        { provide: Perf, useValue: perf },
      ],
    });
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    return fixture;
  }

  it('records a journey with its phases once, and drops a cancelled one', () => {
    perf.start('finance', performance.now() - 40);
    perf.phase('finance', 'apiMs');
    const timing = perf.end('finance')!;
    expect(timing.durationMs).toBeGreaterThanOrEqual(40);
    expect(timing.phases['apiMs']).toBeGreaterThanOrEqual(40);
    expect(perf.end('finance')).toBeNull();
    perf.start('checkout');
    perf.cancel('checkout');
    expect(perf.end('checkout')).toBeNull();
    expect(window.codemartTimings!.map((t) => t.journey)).toEqual(['finance']);
  });

  it('ends the catalog journey once product cards are painted', async () => {
    await store.restore();
    perf.start('catalog');
    const fixture = open(Catalog);
    const page: HTMLElement = fixture.nativeElement;
    await until(() => !!window.codemartTimings!.length, fixture);
    expect(page.querySelector('app-jacket')).not.toBeNull();
    expect(window.codemartTimings![0].journey).toBe('catalog');
  });

  it('ends the checkout journey when the confirmed receipt is visible', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    perf.start('checkout');
    const { id } = await store.checkout();
    perf.phase('checkout', 'apiMs');
    const fixture = open(Receipt, id);
    await until(() => !!window.codemartTimings!.length, fixture);
    const [timing] = window.codemartTimings!;
    expect(timing.journey).toBe('checkout');
    expect(timing.phases['receiptLoadedMs']).toBeGreaterThanOrEqual(timing.phases['apiMs']);
    expect(timing.durationMs).toBeGreaterThanOrEqual(timing.phases['receiptLoadedMs']);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(id);
  });

  it('keeps credentials, cookies and personal API payloads out of recordings', () => {
    const { requestSanitizer, responseSanitizer } = logRocketOptions.network;
    const login = requestSanitizer({
      url: '/api/login',
      headers: { 'X-XSRF-TOKEN': 'token', Cookie: 'laravel_session=x', Accept: 'json' },
      body: '{"username":"student","password":"Demo@2026"}',
    });
    expect(login.body).toBeUndefined();
    expect(login.headers as object).toEqual({ Accept: 'json' });
    const profile = responseSanitizer({
      url: '/api/me',
      headers: { 'Set-Cookie': 'x' },
      body: '{"user":{"email":"nour@example.com","card":"4242"}}',
    });
    expect(profile.body).toBeUndefined();
    expect(profile.headers as object).toEqual({});
    const receipt = responseSanitizer({ url: '/api/orders/CM-1', headers: {}, body: '{}' });
    expect(receipt.body).toBeUndefined();
    // The public catalog has nothing private, so it stays useful for debugging.
    const catalog = responseSanitizer({ url: '/api/products', headers: {}, body: '[]' });
    expect(catalog.body).toBe('[]');
    expect(logRocketOptions.dom.inputSanitizer).toBeTrue();
    expect(logRocketOptions.shouldCaptureIP).toBeFalse();
  });
});
