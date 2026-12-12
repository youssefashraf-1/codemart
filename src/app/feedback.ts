import { Injectable, signal } from '@angular/core';
import { explain } from './shared/explain';
import { ApiError } from './store';

export type Tone = 'success' | 'error';
export const soundKey = 'codemart.sound.v1';

// Notes (Hz) for each feedback tone: a rising pair for success, a falling pair for errors.
const melodies: Record<Tone, number[]> = { success: [660, 880], error: [330, 220] };

@Injectable({ providedIn: 'root' })
export class Feedback {
  readonly status = signal('');
  readonly tone = signal<Tone>('success');
  // Sound preference is a per-device convenience that should survive restarts → local storage.
  readonly sound = signal(this.readSound());
  private timeout = 0;
  private audio?: AudioContext;

  announce(message: string, tone: Tone = 'success') {
    clearTimeout(this.timeout);
    this.status.set(message);
    this.tone.set(tone);
    this.play(tone);
    this.timeout = window.setTimeout(() => this.status.set(''), 4200);
  }

  async attempt(action: () => void | Promise<void>) {
    try {
      await action();
    } catch (error) {
      this.announce(describe(error), 'error');
    }
  }

  toggleSound() {
    const next = !this.sound();
    this.sound.set(next);
    try {
      localStorage.setItem(soundKey, JSON.stringify(next));
    } catch {
      // Storage can be unavailable (private mode); the toggle still works for this visit.
    }
    if (next) this.play('success');
  }

  private readSound(): boolean {
    try {
      return localStorage.getItem(soundKey) !== 'false';
    } catch {
      return true;
    }
  }

  /** A short dot-matrix chatter while a receipt prints; silent when sound is off. */
  printer() {
    this.play('print');
  }

  private play(tone: Tone | 'print') {
    if (!this.sound() || typeof AudioContext === 'undefined') return;
    try {
      this.audio ??= new AudioContext();
      const context = this.audio;
      if (context.state === 'suspended') void context.resume();
      const notes = tone === 'print' ? [1180, 1320, 1180, 1320, 1180, 1500] : melodies[tone];
      const gap = tone === 'print' ? 0.055 : 0.09;
      notes.forEach((frequency, index) => {
        const start = context.currentTime + index * gap;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = tone === 'success' ? 'sine' : tone === 'print' ? 'square' : 'triangle';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        const peak = tone === 'print' ? 0.025 : 0.08;
        const length = tone === 'print' ? 0.04 : 0.16;
        gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + length + 0.01);
      });
    } catch {
      // Audio is an enhancement only; ignore failures.
    }
  }
}

/**
 * The message for a failed action. Validation errors speak for themselves; connection, session,
 * permission and missing-record failures say what kind of problem it was first.
 */
export function describe(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong. Try again.';
  if (!(error instanceof ApiError) || ![0, 401, 403, 404, 419].includes(error.status))
    return error.message;
  const { title } = explain(error);
  return error.message === title ? title : title + ' ' + error.message;
}
