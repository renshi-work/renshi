/** Gives an editor that comes back the focus it had as it went, unless the user is writing somewhere else. */
export function resumeFocus(focus: () => void) {
  const active = document.activeElement
  if (active instanceof HTMLElement && (active.isContentEditable || active.matches('input, textarea'))) return
  focus()
}
