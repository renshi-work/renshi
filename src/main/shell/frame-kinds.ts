import type { Privileges } from 'electron'

/**
 * The window's sandboxed frames, each kind on a scheme of its own (apps' pages on `renshi-app:`). Electron has one slot
 * for the schemes, one for the permission handlers and one for the navigation guard: core fills them (frame-slots.ts)
 * from what each feature says of its kind, and the rules between kinds are here, free of Electron.
 */
export interface FrameKind {
  /** Its scheme, this kind's alone: lowercase, without the colon. */
  scheme: string
  /** What Electron registers the scheme with (`standard`, so each host is an origin). */
  privileges: Privileges
  /** Whether a host of the scheme (lowercase) has frames. Any other address of the scheme loads nowhere and is granted nothing. */
  isFrameHost(host: string): boolean
  /** What its pages may be granted (with the iframe's `allow`), by Electron's names; nothing else. */
  permissions: ReadonlySet<string>
  /** Whether a page may reload and move within its own origin. No page ever leaves it. */
  movesWithinOrigin: boolean
}

/** A navigation in the window (Electron's `will-frame-navigate`, `will-redirect`). */
export interface FrameNavigation {
  url: string
  isMainFrame: boolean
  /** The frame's address before it, when Electron still has the frame. */
  frameUrl?: string
  /** The address of the frame that started it, when one did. */
  initiatorUrl?: string
  /** Renshi's own document started it (the parent setting an iframe's `src`). */
  byMainFrame: boolean
}

/**
 * The origin of an address on `scheme`, or undefined. Node's URL keeps a non-special scheme's host as written and gives
 * it no origin, where Chromium (a standard scheme) lowercases it: so it is worked out here.
 */
export function schemeOrigin(scheme: string, url: string | undefined): string | undefined {
  if (!url?.toLowerCase().startsWith(`${scheme}:`)) return undefined
  try {
    const host = new URL(url).host.toLowerCase()
    return host ? `${scheme}://${host}` : undefined
  } catch {
    return undefined
  }
}

/** Electron's answer with no handler set: every request and check granted, but a synchronous clipboard read. */
const electronDefault = (permission: string) => permission !== 'deprecated-sync-clipboard-read'

/** The window's rules for these kinds. A frame of no kind (Renshi's document, an artifact) keeps Electron's own answers. */
export function frameRules(kinds: readonly FrameKind[]) {
  /** The kind an address belongs to, with its origin when it is a frame's; undefined on no kind's scheme. */
  const kindAt = (url: string | undefined): { kind: FrameKind; origin?: string } | undefined => {
    // A `blob:` address names its maker's origin: that kind's, and never one of its frames'.
    const address = url?.toLowerCase().replace(/^blob:/, '')
    const kind = kinds.find((k) => address?.startsWith(`${k.scheme}:`))
    if (!kind) return undefined
    const origin = schemeOrigin(kind.scheme, url)
    return { kind, origin: origin && kind.isFrameHost(origin.slice(kind.scheme.length + 3)) ? origin : undefined }
  }

  return {
    /** A permission request or check. Electron may have several addresses for who asks: each on a kind's scheme must be allowed it. */
    permissionAllowed(permission: string, ...urls: (string | undefined)[]): boolean {
      const askers = urls.map(kindAt).filter((asker) => asker !== undefined)
      if (!askers.length) return electronDefault(permission)
      return askers.every(({ kind, origin }) => origin !== undefined && kind.permissions.has(permission))
    },

    /**
     * Whether a navigation may go on (the main frame has `will-navigate` too). Once a kind has any part in it, only two may:
     * - Renshi's document loads a kind's page, or takes its frame elsewhere;
     * - a page moves its own frame within its own origin, where its kind lets it.
     * So a page reaches no other origin (another kind's, its siblings' storage) and no other frame, and an artifact never
     * frames a kind's page.
     */
    navigationAllowed(nav: FrameNavigation): boolean {
      const target = kindAt(nav.url)
      if (target && !target.origin) return false
      if (nav.isMainFrame || nav.byMainFrame) return true
      const current = kindAt(nav.frameUrl)
      const initiator = kindAt(nav.initiatorUrl)
      if (!target && !current && !initiator) return true
      return !!target?.kind.movesWithinOrigin && current?.origin === target.origin && initiator?.origin === target.origin
    }
  }
}
