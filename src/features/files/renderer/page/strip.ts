import { formatSize } from '../../shared'
import { mergedText, type OpenFile, type ReadOnlyReason } from './open-files'

/*
 * The one-line strip under a file's header: what state the file is in and what can be done about it. One message at a
 * time, the most pressing one. Words only; StateStrip draws it.
 */

export type StripAction = 'keep-both' | 'keep-mine' | 'use-theirs' | 'compare' | 'end-compare' | 'try-again' | 'save-again' | 'close' | 'open'

export interface Strip {
  icon: 'writing' | 'alert' | 'compare' | 'deleted' | 'lock' | 'link' | null
  tone: 'agent' | 'error' | 'neutral'
  message: string
  /** A path the message ends with: shortened in its middle where there is no room for it. */
  path?: string
  /** The first one is the suggested one. */
  actions: { id: StripAction; label: string }[]
}

const READ_ONLY: Record<ReadOnlyReason, string> = {
  encoding: 'This file is not UTF-8 text. Read-only.',
  protected: 'Git’s and Renshi’s own files are read-only here.',
  permission: 'This file is read-only on disk.'
}

const KEEP_BOTH = { id: 'keep-both', label: 'Keep both' } as const
const KEEP_MINE = { id: 'keep-mine', label: 'Keep mine' } as const
const COMPARE = { id: 'compare', label: 'Compare' } as const

/** "Use the agent’s", "Use theirs". */
export const theirsLabel = (by: 'agent' | 'other') => (by === 'agent' ? 'Use the agent’s' : 'Use theirs')

const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)
/** A reason after "Not saved: ". Only a plain first word is lowered, never a name or an acronym. */
const reason = (text: string) => sentence(text).replace(/^(This|That|The|It|A|An|Could|Cannot)\b/, (word) => word.toLowerCase())

export function stripOf(file: OpenFile, { noun, comparing }: { noun: 'file' | 'document'; comparing: boolean }): Strip | null {
  if (file.deleted) {
    const failed = file.error?.doing === 'save' ? `Not saved: ${reason(file.error.message)}` : null
    return { icon: 'deleted', tone: failed ? 'error' : 'neutral', message: failed ?? `This ${noun} was deleted on disk.`, actions: [{ id: 'save-again', label: 'Save it again' }, { id: 'close', label: 'Close' }] }
  }
  if (file.writing) return { icon: 'writing', tone: 'agent', message: `The agent is writing this ${noun}.`, actions: [] }
  if (file.theirs) {
    const { by } = file.theirs
    const tone = by === 'agent' ? 'agent' : 'neutral'
    const apart = mergedText(file) !== null
    if (comparing) {
      const whose = by === 'agent' ? 'the agent’s' : 'theirs'
      const message = apart ? `Your edits and ${whose} are on different lines.` : `Your edits and ${whose} touch the same lines.`
      return { icon: 'compare', tone, message, actions: [...(apart ? [KEEP_BOTH] : []), { id: 'end-compare', label: 'Close' }] }
    }
    const who = by === 'agent' ? 'The agent' : 'Another app'
    const useTheirs = { id: 'use-theirs', label: theirsLabel(by) } as const
    return apart
      ? { icon: 'alert', tone, message: `${who} changed this ${noun} while you were editing.`, actions: [KEEP_BOTH, KEEP_MINE, useTheirs, COMPARE] }
      : { icon: 'alert', tone, message: `${who} changed the same lines you were editing.`, actions: [COMPARE, KEEP_MINE, useTheirs] }
  }
  if (file.error?.doing === 'save') return { icon: 'alert', tone: 'error', message: `Not saved: ${reason(file.error.message)}`, actions: [{ id: 'try-again', label: 'Try again' }] }
  if (file.disk?.kind === 'too-large' && file.disk.text !== undefined) {
    return { icon: null, tone: 'neutral', message: `Showing the first 1 MB of ${formatSize(file.disk.size)}. Read-only.`, actions: [{ id: 'open', label: 'Open' }] }
  }
  if (file.disk?.kind === 'text' && file.disk.readOnly) return { icon: 'lock', tone: 'neutral', message: READ_ONLY[file.disk.readOnly], actions: [] }
  if (file.disk?.kind === 'text' && file.disk.linkedTo) return { icon: 'link', tone: 'neutral', message: 'A link: saving changes', path: file.disk.linkedTo, actions: [] }
  return null
}
