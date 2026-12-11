import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { routes } from './app.routes';
import { demoPassword } from './domain';
import { Office } from './office/office';
import { Auth } from './public/auth';
import { Profile } from './student/profile';
import { Learning } from './student/learning';
import { Cohorts } from './public/cohorts';
import { Bag } from './student/bag';
import { Receipt } from './orders/receipt';
import { Catalog } from './public/catalog';
import { Home } from './public/home';
import { Store } from './store';
import { api, isolateStorage, mockSessionApi } from './testing';

function routeFor(path: string) {
  return { snapshot: { routeConfig: { path }, queryParamMap: new Map() } };
}

describe('CodeMart pages', () => {
  let restore: () => void;
  let store: Store;

  beforeEach(() => {
    restore = isolateStorage();
    mockSessionApi();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    store = TestBed.inject(Store);
  });
  function useRoute(path: string, signedIn?: Store) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ActivatedRoute, useValue: routeFor(path) },
        ...(signedIn ? [{ provide: Store, useValue: signedIn }] : []),
      ],
    });
  }

  afterEach(() => {
    restore();
  });

  it('login page offers demo accounts and fills credentials', () => {
    useRoute('login');
    const fixture = TestBed.createComponent(Auth);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const demos = page.querySelectorAll<HTMLButtonElement>('.demo-buttons button');
    expect(demos.length).toBe(3);
    demos[1].click();
    const form = (fixture.componentInstance as unknown as { form: { username: string } }).form;
    expect(form.username).toBe('finance');
    expect(page.querySelector('input[type="file"]')).toBeNull();
  });

  it('signup page collects photo, card and learning preferences', () => {
    useRoute('signup');
    const fixture = TestBed.createComponent(Auth);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('input[type="email"]')).not.toBeNull();
    expect(page.querySelector('input[type="file"]')).not.toBeNull();
    expect(page.querySelector('select[name="card"]')).not.toBeNull();
    expect(page.querySelector('select[name="schedule"]')).not.toBeNull();
    expect(page.querySelector('input[name="updates"]')).not.toBeNull();
  });

  it('profile shows the signed-in student details', async () => {
    await store.login('student', demoPassword);
    const fixture = TestBed.createComponent(Profile);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Nour Hassan');
    expect(text).toContain('student@codemart.example');
    expect(text).toContain('•••• 4242');
  });

  it('finance workspace hides the catalog from accounting but shows it to admins', async () => {
    await store.login('finance', demoPassword);
    let fixture = TestBed.createComponent(Office);
    fixture.detectChanges();
    const menu = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav.tabs button')).map(
        (button) => button.textContent?.trim(),
      );
    expect(fixture.nativeElement.querySelector('app-finance-chart')).not.toBeNull();
    expect(menu()).not.toContain('Catalog');
    fixture.destroy();
    await store.logout();
    await store.login('admin', demoPassword);
    fixture = TestBed.createComponent(Office);
    fixture.detectChanges();
    expect(menu()).toContain('Catalog');
  });

  it('my learning marks the next installment and locks its pay button while paying', async () => {
    await store.login('student', demoPassword);
    const fixture = TestBed.createComponent(Learning);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelectorAll('.ticket-strip .ticket').length).toBe(3);
    const next = page.querySelector('.ticket.next');
    expect(next?.textContent).toContain('Installment 2 of 3');
    expect(next?.textContent).toContain('Pay next');
    expect(page.querySelector('.next-payment')?.textContent).toContain('EGP 4,000');
    const pay = next!.querySelector<HTMLButtonElement>('button')!;
    pay.click();
    fixture.detectChanges();
    expect(pay.disabled).toBeTrue();
    expect(pay.textContent).toContain('Paying');
    await fixture.whenStable();
    await settle(fixture, () => !!page.querySelector('.ticket.stamping'));
    expect(page.querySelector('.ticket.next')?.textContent).toContain('Installment 3 of 3');
    // The paid ticket carries the stamp with the payment date Laravel confirmed.
    const stamped = page.querySelectorAll('.ticket.paid .paid-stamp');
    expect(stamped.length).toBe(2);
    expect(page.querySelector('.ticket.stamping .paid-stamp')?.textContent).toContain('PAID');
  });

  it('cohorts page shows the three-part schedule from the API', async () => {
    useRoute('cohorts');
    const fixture = TestBed.createComponent(Cohorts);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.textContent).toContain('EGP 3,800 × 3');
    const toggle = Array.from(page.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Payment schedule'),
    )!;
    toggle.click();
    for (let i = 0; i < 50 && !page.querySelector('.installment-preview'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      fixture.detectChanges();
    }
    expect(page.querySelectorAll('.installment-preview li').length).toBe(3);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  async function settle(fixture: { detectChanges(): void }, done: () => boolean) {
    for (let i = 0; i < 50 && !done(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      fixture.detectChanges();
    }
  }

  it('bag keeps its items after a failed checkout and offers a retry', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    api.failNextCheckout = true;
    const fixture = TestBed.createComponent(Bag);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const button = () =>
      Array.from(page.querySelectorAll<HTMLButtonElement>('aside button')).at(-1)!;
    expect(page.textContent).toContain('Angular in Practice');
    button().click();
    fixture.detectChanges();
    expect(button().disabled).toBeTrue();
    expect(button().textContent).toContain('Placing order');
    await settle(fixture, () => !!page.querySelector('.form-error'));
    expect(page.querySelector('.form-error')?.textContent).toContain('Your bag is unchanged');
    expect(button().textContent).toContain('Try again');
    expect(page.textContent).toContain('Angular in Practice');
  });

  it('one order number opens a student receipt and an Accounting copy with the royalty', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    const { id } = await store.checkout();
    const open = async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideRouter(routes),
          { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
          { provide: Store, useValue: store },
        ],
      });
      const fixture = TestBed.createComponent(Receipt);
      fixture.detectChanges();
      const page: HTMLElement = fixture.nativeElement;
      await settle(fixture, () => !!page.querySelector('.receipt'));
      return { page, fixture };
    };
    let { page, fixture } = await open();
    expect(page.querySelector('h1')?.textContent).toContain(id);
    expect(page.querySelector('.paper-receipt')).not.toBeNull();
    expect(page.textContent).toContain('EGP 1,250');
    expect(page.textContent).toContain('Download');
    expect(page.textContent).not.toContain('Royalty');
    await store.logout();
    await store.login('finance', demoPassword);
    ({ page, fixture } = await open());
    expect(page.textContent).toContain('Accounting copy');
    expect(page.querySelector('app-royalty-slip')).toBeNull();
    page.querySelector<HTMLButtonElement>('.row-select')!.click();
    fixture.detectChanges();
    const slip = page.querySelector('app-royalty-slip');
    expect(slip?.textContent).toContain('Royalty slip · ' + id);
    expect(slip?.textContent).toContain('12%');
    expect(slip?.textContent).toContain('EGP 150');
    expect(page.textContent).toContain(id);
    expect(page.textContent).toContain('Dina Sami');
    expect(page.textContent).toContain('EGP 150');
    expect(page.textContent).not.toContain('Download');
  });

  it('catalog jackets open from the keyboard and keep focus on the visible side', async () => {
    await store.restore();
    useRoute('store', store);
    const fixture = TestBed.createComponent(Catalog);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    document.body.append(page);
    try {
      const jacket = page.querySelector('app-jacket')!;
      const flip = jacket.querySelector<HTMLButtonElement>('.jacket-flip')!;
      expect(flip.getAttribute('aria-expanded')).toBe('false');
      expect(jacket.querySelector<HTMLElement>('.jacket-back')!.inert).toBeTrue();
      flip.focus();
      flip.click(); // Enter and Space activate a native button the same way.
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(jacket.classList).toContain('open');
      expect(jacket.querySelector<HTMLElement>('.jacket-front')!.inert).toBeTrue();
      expect(document.activeElement?.classList).toContain('jacket-back-title');
      jacket.querySelector<HTMLButtonElement>('.jacket-close')!.click();
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(document.activeElement).toBe(flip);
    } finally {
      page.remove();
    }
  });

  it('catalog switches collections and offers a way back from an empty track', async () => {
    await store.restore();
    useRoute('store', store);
    const fixture = TestBed.createComponent(Catalog);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const tab = (name: string) =>
      Array.from(page.querySelectorAll<HTMLButtonElement>('.track-switch button')).find(
        (b) => b.textContent?.trim() === name,
      )!;
    tab('Data').click();
    fixture.detectChanges();
    expect(tab('Data').getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelectorAll('app-jacket').length).toBe(2);
    expect(page.querySelector('.collection-slide')?.getAttribute('data-direction')).toBe('forward');
    const search = page.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'zzz';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(page.querySelector('.track-empty h2')?.textContent).toContain('Data shelf');
    page.querySelector<HTMLButtonElement>('.track-empty button')!.click();
    fixture.detectChanges();
    expect(tab('All tracks').getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelectorAll('app-jacket').length).toBe(6);
    expect(store.preferredTrack()).toBeNull();
  });

  it('home poster opens its track collection with cohort and products', async () => {
    await store.restore();
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelectorAll('.poster').length).toBe(3);
    const cyber = page.querySelectorAll<HTMLButtonElement>('.poster-face')[2];
    cyber.click();
    fixture.detectChanges();
    expect(cyber.getAttribute('aria-expanded')).toBe('true');
    const collection = page.querySelector('#collection-Cyber')!;
    expect(collection.textContent).toContain('Cyber Defense');
    expect(collection.querySelectorAll('app-jacket').length).toBe(2);
    expect(store.preferredTrack()).toBe('Cyber');
    store.rememberTrack(null);
  });

  it('bookshelf shelves purchases with downloads and settles a new order', async () => {
    await store.login('student', demoPassword);
    await store.toggleCart('angular');
    const { id } = await store.checkout();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap({ view: 'orders', new: id })) },
        },
        { provide: Store, useValue: store },
      ],
    });
    const fixture = TestBed.createComponent(Learning);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const book = page.querySelector('.book.arriving');
    expect(book?.textContent).toContain('Angular in Practice');
    expect(book?.querySelector('button')?.getAttribute('aria-label')).toBe(
      'Download Angular in Practice',
    );
  });

  it('finance ledger traces a monthly figure back to its tuition payment', async () => {
    await store.login('finance', demoPassword);
    const fixture = TestBed.createComponent(Office);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    await settle(fixture, () => page.textContent!.includes('EGP 4,000'));
    const sources = Array.from(page.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.getAttribute('aria-label')?.includes('Web ledger'),
    )!;
    sources.click();
    fixture.detectChanges();
    const rows = () => Array.from(page.querySelectorAll('tr.ledger-row'));
    expect(rows().every((row) => row.textContent?.includes('Web'))).toBeTrue();
    const payment = rows().find((row) => row.getAttribute('data-source') === 'payment')!;
    expect(payment.textContent).toContain('EGP 4,000');
    payment.querySelector<HTMLButtonElement>('.row-select')!.click();
    await settle(fixture, () => !!page.querySelector('.source-card'));
    const card = page.querySelector('.source-card')!;
    expect(card.textContent).toContain('CM-101');
    expect(card.textContent).toContain('Nour Hassan');
    page.querySelector<HTMLButtonElement>('button[aria-label="Next month"]')!.click();
    fixture.detectChanges();
    expect(page.querySelector('.month-slide')?.getAttribute('data-direction')).toBe('forward');
    expect(page.querySelector('.source-card')).toBeNull();
  });
});
