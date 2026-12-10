const MODIFIERS = new Set(['Meta', 'Control', 'Alt', 'Shift'])

/**
 * Marks `<html data-pointer>` while the last input came from a mouse or trackpad.
 * The `focus-visible` variant (@renshi/design theme.css) skips it, so a click never leaves a
 * focus ring behind, not even when a closing menu or dialog moves focus back to
 * its trigger; the keyboard brings rings back.
 */
export function trackInputModality() {
  const root = document.documentElement
  window.addEventListener('pointerdown', () => root.setAttribute('data-pointer', ''), true)
  window.addEventListener(
    'keydown',
    (e) => {
      if (!MODIFIERS.has(e.key)) root.removeAttribute('data-pointer')
    },
    true
  )
}
