import type { PermissionRequest } from '../../../../shared/core/transcript'

export type PermissionDecision = 'allow' | 'always' | 'deny'

/** The key event fields the decision reads (a DOM `KeyboardEvent` has them all). */
export interface KeyPress {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  isComposing?: boolean
}

/** A plain permission request: not questions, not keys (those cards keep their own keys). */
export const isPermission = (request: PermissionRequest | undefined): request is PermissionRequest =>
  !!request && !request.questions && !request.appKey

/**
 * What a key answers to a permission request: Esc denies, Enter allows once, mod+Enter allows for this chat (when the
 * request offers it). Anything else, and keys while an input method composes, answer nothing.
 */
export function permissionKey(e: KeyPress, { canAlwaysAllow }: { canAlwaysAllow?: boolean }): PermissionDecision | null {
  if (e.isComposing || e.altKey || e.shiftKey) return null
  const mod = e.metaKey || e.ctrlKey
  if (e.key === 'Escape') return mod ? null : 'deny'
  if (e.key !== 'Enter') return null
  if (!mod) return 'allow'
  return canAlwaysAllow ? 'always' : null
}

/** A field that takes typed text: keys there are its own. */
export function isTextField(el: Element): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))
}

/** An element Enter activates by itself (a button, a link, a tab…): Enter there presses it, it does not allow. */
export function pressesOnEnter(el: Element): boolean {
  return !!el.closest('button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"]')
}

/**
 * A key the user pressed on Renshi itself: not one a script made (an app's page relays its keys up as made events,
 * `FramePlace.key`), and not from inside an app's frame (`data-app-frame`). Only these answer the agent's requests.
 */
export function userKey(e: { isTrusted: boolean; target: EventTarget | null }): boolean {
  if (!e.isTrusted) return false
  const target = e.target as { closest?: (selector: string) => unknown } | null
  return !target?.closest?.('[data-app-frame]')
}
