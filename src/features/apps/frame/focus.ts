import type { FramePort } from './port'

/**
 * A page's programmatic `focus()` (React's `autoFocus`, `ref.focus()`) while the frame does not have focus: asked of Renshi
 * first, which grants it only while its own focus is free (on its body or this frame), then proceeds. The window blocks
 * a sandboxed frame taking focus without a click anyway (`BlockingFocusWithoutUserActivation`, docs/adr/0007); this
 * keeps the cases that work today working. A focus inside a focused frame goes straight on.
 */
export function askBeforeFocus(win: Window & typeof globalThis, port: FramePort) {
  const original = win.HTMLElement.prototype.focus
  win.HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
    if (win.document.hasFocus()) return original.call(this, options)
    port.ask('focus', {}).then(
      (granted) => granted === true && original.call(this, options),
      () => undefined
    )
  }
}
