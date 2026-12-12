import { Injectable } from '@angular/core';
import type LogRocketSdk from 'logrocket';
import { Account } from './domain';
import { logRocketAppId } from './telemetry.config';

/** The three user-facing journeys Phase 12 measures. */
export type Journey = 'catalog' | 'checkout' | 'finance';

export interface Timing {
  journey: Journey;
  /** Start of the journey → the result is painted on screen. */
  durationMs: number;
  /** Extra phases, e.g. how long the API took inside the journey. */
  phases: Record<string, number>;
  at: string;
}

/** LogRocket custom event names, one dashboard metric each. */
export const eventNames: Record<Journey, string> = {
  catalog: 'Catalog cards visible',
  checkout: 'Checkout receipt visible',
  finance: 'Finance totals visible',
};

declare global {
  interface Window {
    /** Every measured journey in this tab, for the performance case study. */
    codemartTimings?: Timing[];
  }
}

// API paths whose request or response bodies hold credentials or personal or payment data.
const privateRequests = /\/api\/(login|register|profile)\b/;
const privateResponses =
  /\/api\/(me|login|register|profile|student\/|orders|finance\/|bag|enrollments|invoices)\b/;

type Headers = Record<string, string | null | undefined>;
interface Traffic {
  url?: string;
  headers: Headers;
  body?: string;
}
function withoutSecrets(headers: Headers = {}) {
  const safe: Headers = {};
  for (const [name, value] of Object.entries(headers))
    if (!/cookie|xsrf|csrf|authorization/i.test(name)) safe[name] = value;
  return safe;
}

/** Recording options: never record what visitors type, nor private API payloads. */
export const logRocketOptions = {
  shouldCaptureIP: false,
  dom: { inputSanitizer: true },
  network: {
    requestSanitizer<T extends Traffic>(request: T): T {
      request.headers = withoutSecrets(request.headers);
      if (privateRequests.test(request.url ?? '')) request.body = undefined;
      return request;
    },
    responseSanitizer<T extends Traffic>(response: T): T {
      response.headers = withoutSecrets(response.headers);
      if (privateResponses.test(response.url ?? '')) response.body = undefined;
      return response;
    },
  },
};

/** Waits until Angular's latest change has been painted. */
export function afterPaint() {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

@Injectable({ providedIn: 'root' })
export class Perf {
  private readonly started = new Map<Journey, number>();
  private readonly phases = new Map<Journey, Record<string, number>>();
  /**
   * LogRocket loads as its own chunk, only when a project ID is configured, so it never adds to
   * the first download (Phase 12 measured +17 kB compressed when it was bundled).
   */
  private readonly sdk: Promise<typeof LogRocketSdk | null> =
    logRocketAppId && typeof window !== 'undefined'
      ? import('logrocket').then(({ default: logRocket }) => {
          logRocket.init(logRocketAppId, logRocketOptions);
          return logRocket;
        })
      : Promise.resolve(null);

  /** Session recordings are linked to an account ID and role only: no name or email. */
  identify(user: Account | null) {
    if (user) void this.sdk.then((sdk) => sdk?.identify(user.id, { role: user.role }));
  }

  /** Starts a journey. `at` is a performance.now() time; 0 means the page load itself. */
  start(journey: Journey, at = performance.now()) {
    this.started.set(journey, at);
    this.phases.set(journey, {});
    performance.mark('codemart:' + journey + ':start', { startTime: at });
  }

  /** Abandons a journey without recording it, e.g. when checkout fails. */
  cancel(journey: Journey) {
    this.started.delete(journey);
  }

  running(journey: Journey) {
    return this.started.has(journey);
  }

  /** Records a phase inside a running journey, in ms since it started. */
  phase(journey: Journey, name: string) {
    const start = this.started.get(journey);
    if (start === undefined) return;
    this.phases.get(journey)![name] = Math.round(performance.now() - start);
  }

  /** Ends a journey now: call it once the result has been painted. */
  end(journey: Journey) {
    const start = this.started.get(journey);
    if (start === undefined) return null;
    this.started.delete(journey);
    const timing: Timing = {
      journey,
      durationMs: Math.round(performance.now() - start),
      phases: this.phases.get(journey) ?? {},
      at: new Date().toISOString(),
    };
    performance.measure('codemart:' + journey, { start, end: performance.now() });
    (window.codemartTimings ??= []).push(timing);
    void this.sdk.then((sdk) =>
      sdk?.track(eventNames[journey], { durationMs: timing.durationMs, ...timing.phases }),
    );
    return timing;
  }
}
