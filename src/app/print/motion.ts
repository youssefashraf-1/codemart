/** True when the visitor asked the system for reduced motion. */
export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Slides freshly rendered content into place: later tracks or months come from the right, earlier ones from
 * the left. Only opacity and horizontal position animate, so table columns and headings stay aligned.
 */
export function slideIn(elements: Iterable<Element>, direction: 'forward' | 'back') {
  if (prefersReducedMotion()) return;
  const offset = direction === 'forward' ? 48 : -48;
  for (const element of elements)
    element.animate?.(
      [
        { opacity: 0, transform: `translateX(${offset}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 340, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
}
