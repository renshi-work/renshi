import type { PasteBrought, WebMedia } from '@/editor'
import type { MediaKind } from '../../../../shared/core/media'

/*
 * The one-line bar about a document's media, apart from the strip of its state: a paste's pictures being copied, what it
 * left on the web, with the offer to save it here, and what could not be added. Words only; MediaBar draws it.
 */

export interface MediaNote {
  /** Why files were not added or saved, in words. */
  refused: string | null
  /** What the last paste brought: its pictures being copied, and those that do not show. */
  offer: PasteBrought | null
  /** On their way from the web. */
  saving: WebMedia[]
}

export const NO_NOTE: MediaNote = { refused: null, offer: null, saving: [] }

const NOUNS: Record<MediaKind, string> = { image: 'image', video: 'video', audio: 'sound' }

/** "image", "images", "media files" when they are of several kinds. */
function nounFor(web: readonly WebMedia[]): string {
  const kinds = new Set(web.map((m) => m.kind))
  return `${kinds.size === 1 ? NOUNS[web[0].kind] : 'media file'}${web.length === 1 ? '' : 's'}`
}

const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)
/** One reason as main words it; several as their number and the first. */
const because = (reasons: string[], what: string) => (reasons.length === 1 ? sentence(reasons[0]) : `${reasons.length} ${what} ${sentence(reasons[0])}`)

const without = (web: readonly WebMedia[], gone: readonly WebMedia[]) => web.filter((m) => !gone.some((g) => g.href === m.href))

/** Files pasted or dropped were refused. */
export const addingRefused = (note: MediaNote, reasons: string[]): MediaNote => ({ ...note, refused: because(reasons, 'files could not be added.') })

/** A paste brought something: the offer is about that one alone. */
export const pasteBrought = (note: MediaNote, offer: NonNullable<MediaNote['offer']>): MediaNote => ({ ...note, refused: null, offer })

export const savingStarted = (note: MediaNote, web: WebMedia[]): MediaNote => ({ ...note, refused: null, saving: [...note.saving, ...web] })

/** Saved or not: what failed stays a link, whose card offers it again. */
export function savingEnded(note: MediaNote, web: WebMedia[], reasons: string[]): MediaNote {
  const left = note.offer ? without(note.offer.web, web) : []
  return {
    refused: reasons.length ? because(reasons, `${nounFor(web)} could not be saved here.`) : note.refused,
    offer: left.length ? { web: left, lost: 0 } : null,
    saving: without(note.saving, web)
  }
}

/** The shown message is put away; the one behind it shows. */
export const dismissed = (note: MediaNote): MediaNote => (note.refused ? { ...note, refused: null } : { ...note, offer: null })

export interface MediaMessage {
  tone: 'busy' | 'refused' | 'offer'
  words: string
  /** What the button saves, and says. */
  save?: { web: WebMedia[]; label: string }
}

/** Another page's pictures that only it can show (an email's, in a browser): copied with text, they never come. */
const LOST = (count: number) =>
  count === 1
    ? '1 picture could not be pasted: only the page it was copied from can show it. Copy it by itself to add it.'
    : `${count} pictures could not be pasted: only the page they were copied from can show them. Copy each one by itself to add it.`

/** What the bar says, one message at a time; `named` are the addresses the document still names. */
export function mediaMessage({ refused, offer, saving }: MediaNote, named: ReadonlySet<string>): MediaMessage | null {
  if (saving.length) return { tone: 'busy', words: `Saving ${saving.length === 1 ? 'the' : saving.length} ${nounFor(saving)} here…` }
  if (refused) return { tone: 'refused', words: refused }
  if (!offer) return null
  if (offer.adding) return { tone: 'busy', words: `Adding ${offer.adding === 1 ? 'the picture' : `${offer.adding} pictures`} here…` }
  const web = offer.web.filter((m) => named.has(m.href))
  const words: string[] = []
  if (offer.refused?.length) words.push(because(offer.refused, 'pictures could not be added.'))
  if (web.length) words.push(`${web.length} ${nounFor(web)} here ${web.length === 1 ? 'is on the web, so it shows as a link.' : 'are on the web, so they show as links.'}`)
  if (offer.lost) words.push(LOST(offer.lost))
  if (!words.length) return null
  return { tone: 'offer', words: words.join(' '), ...(web.length && { save: { web, label: `Save ${nounFor(web)} here` } }) }
}
