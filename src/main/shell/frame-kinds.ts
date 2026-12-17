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
  /** Whether its pages may hold frames of `https:` sites (those its CSP's `frame-src` names). Such a frame is granted nothing. */
  framesSites?: boolean
}

/** What the rules read of a frame of the window (Electron's `WebFrameMain`). */
export interface FrameNode {
  url: string
  parent: FrameNode | null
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
  /** The addresses of the frames around it, its parent's first, when Electron still has it. */
  ancestorUrls?: readonly string[]
}

/** A permission request or check. */
export interface PermissionAsk {
  permission: string
  /** The address of the document that asks; none for a worker's check. */
  url?: string
  /** Its origin, when Electron gives it (checks only). On a kind's scheme, each of the two must be allowed it. */
  origin?: string
  isMainFrame: boolean
  /** The address Electron gives for the frame around the one that asks (checks only). */
  embedder?: string
  /** Every frame of the window now. Electron says who asks by its address alone, so the rules look for it there. */
  frames(): readonly FrameNode[]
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

  const onKind = (url: string | undefined) => !!kindAt(url)
  const insideKind = (frame: FrameNode): boolean => !!frame.parent && (onKind(frame.parent.url) || insideKind(frame.parent))

  /**
   * Whether a frame that is no kind's own is one a kind's page made (`about:blank`, `srcdoc`, a site it frames): such a
   * frame is as little trusted as the page. Two frames may share an address: one inside a kind's page is enough. One
   * that is gone already is taken for such a frame while a kind's page is open.
   */
  const madeByKind = ({ url, origin, embedder, frames }: PermissionAsk): boolean => {
    if (onKind(embedder)) return true
    const all = frames()
    const asking = all.filter((frame) => frame.parent && (url === undefined ? !!origin && frame.url.startsWith(origin) : frame.url === url))
    return asking.length ? asking.some(insideKind) : all.some((frame) => onKind(frame.url))
  }

  return {
    /** Whether a permission is granted. */
    permissionAllowed(ask: PermissionAsk): boolean {
      const askers = [ask.url, ask.origin].map(kindAt).filter((asker) => asker !== undefined)
      if (askers.length) return askers.every(({ kind, origin }) => origin !== undefined && kind.permissions.has(ask.permission))
      return (ask.isMainFrame || !madeByKind(ask)) && electronDefault(ask.permission)
    },

    /**
     * Whether a navigation may go on (the main frame has `will-navigate` too). Once a kind has any part in it, only three may:
     * - Renshi's document loads a kind's page, or takes its frame elsewhere;
     * - a page moves its own frame within its own origin, where its kind lets it;
     * - a frame inside a page goes to an `https:` site, where the page's kind lets it.
     * So a page reaches no other origin of Renshi's (another kind's, its siblings' storage) and no other frame, and an
     * artifact never frames a kind's page.
     */
    navigationAllowed(nav: FrameNavigation): boolean {
      const target = kindAt(nav.url)
      if (target && !target.origin) return false
      if (nav.isMainFrame || nav.byMainFrame) return true
      const around = nav.ancestorUrls?.map(kindAt).find((kind) => kind !== undefined)
      if (around) return !!around.kind.framesSites && /^https:/i.test(nav.url)
      const current = kindAt(nav.frameUrl)
      const initiator = kindAt(nav.initiatorUrl)
      if (!target && !current && !initiator) return true
      return !!target?.kind.movesWithinOrigin && current?.origin === target.origin && initiator?.origin === target.origin
    }
  }
}
