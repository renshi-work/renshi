import type { LinksOpenIn } from './types'

/**
 * The saved "Open links in": a file from before it, or one it makes no sense in, opens links in the main browser. An
 * identity that is gone (an older Renshi, which does not know this setting, deleted it) reads as deleted: Private.
 */
export function storedLinksOpenIn(stored: unknown, identities: { id: string }[]): LinksOpenIn {
  const { kind, identity, deleted } = (stored ?? {}) as { kind?: unknown; identity?: unknown; deleted?: unknown }
  if (kind === 'private') return typeof deleted === 'string' ? { kind, deleted } : { kind }
  if (kind !== 'identity' || typeof identity !== 'string') return { kind: 'main' }
  return identities.some((i) => i.id === identity) ? { kind, identity } : { kind: 'private', deleted: '' }
}
