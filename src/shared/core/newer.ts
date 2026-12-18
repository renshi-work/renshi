import type { MessagePart } from './transcript'

/**
 * Data a newer Renshi saved (the user went back to this version): what stands in its place. It is read, shown as this and
 * saved again untouched, never dropped.
 */
export const NEEDS_NEWER = 'Needs a newer Renshi'

/** A part of a message this version has no name for. */
export const isUnknownPart = (p: MessagePart): boolean => !('text' in p) && !('artifactId' in p)
