import type { ChatId } from '../../../shared/core/ids'
import type { Clip, clipBrowserFate } from '../shared'

/** How long a selection's text is kept (main cuts it there and marks it `cut`). */
const CLIP_TEXT_MAX = 20_000

const number = new Intl.NumberFormat('en-US')
const count = (n: number, word: string) => `${number.format(n)} ${word}${n === 1 ? '' : 's'}`

/** "2 images": the pictures of a selection, shown after its pill's title; '' for an image or a selection of text only. */
export function clipPictureCount(c: Pick<Clip, 'clip' | 'pictures'>): string {
  return c.clip === 'selection' && c.pictures.length ? count(c.pictures.length, 'image') : ''
}

/** The card's first line: "Image · 1040 × 400", "Selection · 148 characters", "Selection · 287 characters, 2 images". */
export function clipHeading(c: Pick<Clip, 'clip' | 'pictures' | 'text'>): string {
  if (c.clip === 'image') {
    const p = c.pictures[0]
    return p ? `Image · ${p.width} × ${p.height}` : 'Image'
  }
  const parts = [c.text?.value ? count(c.text.value.length, 'character') : '', clipPictureCount(c)].filter(Boolean)
  return parts.length ? `Selection · ${parts.join(', ')}` : 'Selection'
}

/** Under a cut selection's text. */
export const clipCutNote = (c: Pick<Clip, 'text'>): string | null => (c.text?.cut ? `Cut at ${number.format(CLIP_TEXT_MAX)} characters` : null)

/** What the card's last line needs to name: an identity and a chat. */
export interface ClipNames {
  identity(id: string): string
  chat(id: ChatId): string
}

/**
 * What sending will do with a clip's browser, as its card says it: `clipBrowserFate`'s answer and the chat that drives
 * the browser (for `other_chat`).
 */
export type ClipFateLine = ReturnType<typeof clipBrowserFate> & { driver?: ChatId }

/**
 * The card's last line about the clip's browser: what sending will do with it (unsent, from `clipBrowserFate`), or
 * what sending did (sent). Null: nothing to say (the chat already drives it; sent without giving it).
 */
export function clipBrowserLine(c: Pick<Clip, 'browser' | 'given'>, fate: ClipFateLine | null, names: ClipNames): string | null {
  const name = c.browser.name
  if (!fate) return c.given ? `Gave the browser ${name} to this chat` : null
  switch (fate.fate) {
    case 'given': {
      const line = `Sending gives the browser ${name} to this chat.`
      return fate.identityNotGiven && c.browser.identity
        ? `${line} ${names.identity(c.browser.identity)} isn't given to this project; the agent gets this browser only.`
        : line
    }
    case 'other_chat':
      return `${fate.driver ? names.chat(fate.driver) : 'Another chat'} is using ${name}: it stays there.`
    case 'closed':
      return `${name} is closed: the page details go without it.`
    case 'no_tools':
      return 'This chat has no browser tools (No profile).'
    case 'already':
      return null
  }
}
