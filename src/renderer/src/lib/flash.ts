/** Lights a place up for a moment, once it came into view by itself: what changed there (`change`), or only what is meant. */
export function flash(element: Element, what: 'change' | 'place' = 'change') {
  element.animate([{ backgroundColor: what === 'change' ? 'color-mix(in oklch, var(--agent) 28%, transparent)' : 'color-mix(in oklch, var(--foreground) 22%, transparent)' }, { backgroundColor: 'transparent' }], { duration: 1800, easing: 'ease-in' })
}
