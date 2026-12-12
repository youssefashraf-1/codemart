import { Component, computed, input } from '@angular/core';
import { Track } from '../domain';

/** Deterministic dot plot so a Data poster looks the same on every visit and in every test. */
function dots(seed: number) {
  const points: { x: number; y: number; r: number; o: number }[] = [];
  let value = seed;
  const next = () => (value = (value * 9301 + 49297) % 233280) / 233280;
  for (let column = 0; column < 9; column++) {
    const height = 2 + Math.round(next() * 5);
    for (let row = 0; row < height; row++)
      points.push({
        x: 8 + column * 11,
        y: 92 - row * 11,
        r: 3.2 + next() * 1.6,
        o: 0.45 + next() * 0.55,
      });
  }
  return points;
}

/**
 * The printed identity of each track: oversized braces for Web, a dot plot for Data and
 * ransom-note cutout lettering for Cyber. Purely decorative, so it is hidden from assistive technology.
 */
@Component({
  selector: 'app-track-art',
  host: {
    class: 'track-art',
    'aria-hidden': 'true',
    '[attr.data-track]': 'track()',
    '[attr.data-size]': 'size()',
  },
  template: `
    @switch (track()) {
      @case ('Web') {
        <span class="art-braces"
          ><span>&#123;</span><span class="art-slash">/</span><span>&#125;</span></span
        >
      }
      @case ('Data') {
        <svg class="art-dots" viewBox="0 0 104 100" focusable="false">
          <line x1="2" y1="98" x2="102" y2="98" />
          @for (p of points(); track $index) {
            <circle [attr.cx]="p.x" [attr.cy]="p.y" [attr.r]="p.r" [attr.fill-opacity]="p.o" />
          }
        </svg>
      }
      @case ('Cyber') {
        <span class="art-cutout">
          @for (letter of letters(); track $index) {
            <span [style.--tilt]="tilts[$index % tilts.length] + 'deg'">{{ letter }}</span>
          }
        </span>
      }
    }
  `,
})
export class TrackArt {
  readonly track = input.required<Track>();
  /** poster (landing wall), jacket (product cover) or spine (bookshelf). */
  readonly size = input<'poster' | 'jacket' | 'spine'>('jacket');
  /** Cutout lettering spells the word; posters use CYBER, smaller sizes use SEC. */
  readonly word = input('');
  protected readonly points = computed(() => dots(this.size() === 'poster' ? 11 : 7));
  protected readonly letters = computed(() =>
    (this.word() || (this.size() === 'poster' ? 'CYBER' : 'SEC')).split(''),
  );
  protected readonly tilts = [-6, 4, -3, 7, -5, 3];
}
