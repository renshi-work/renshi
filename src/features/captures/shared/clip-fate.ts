import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Clip } from './types'

/**
 * What sending a clip does with its browser (the `clip_sent` telemetry's values): `given` to the chat, or why not:
 * the chat drives it `already`, `other_chat` drives it (it stays there), it was `closed`, or the chat has `no_tools`
 * ("No profile": no browser tools).
 */
export type ClipBrowserFate = 'given' | 'already' | 'other_chat' | 'closed' | 'no_tools'

/** An open browser of the session, as the fate of a clip sees it. */
export interface ClipFateBrowser {
  id: BrowserId
  /** The chat that drives it; none: the user's own. */
  driver?: ChatId
}

/** The chat the message goes out in. */
export interface ClipFateChat {
  id: ChatId
  /** It has browser tools (a profile, not "No profile"). */
  hasBrowser: boolean
  /** The identities given to its project; unknown: not said. */
  identities?: readonly string[]
}

/**
 * What sending `clip` in `chat` does with its browser, with the session's open `browsers` as they are now (the slice's
 * `beforeSend` and the pill's hover card read the same rule). `identityNotGiven`: the browser is given although its
 * identity is not given to the project (the user may hand such a browser over; the card says so).
 */
export function clipBrowserFate(
  clip: Pick<Clip, 'browser'>,
  browsers: readonly ClipFateBrowser[],
  chat: ClipFateChat
): { fate: ClipBrowserFate; identityNotGiven: boolean } {
  const browser = browsers.find((b) => b.id === clip.browser.id)
  const fate: ClipBrowserFate = !browser
    ? 'closed'
    : !chat.hasBrowser
      ? 'no_tools'
      : browser.driver === chat.id
        ? 'already'
        : browser.driver
          ? 'other_chat'
          : 'given'
  const identity = clip.browser.identity
  const identityNotGiven = fate === 'given' && !!identity && !!chat.identities && !chat.identities.includes(identity)
  return { fate, identityNotGiven }
}
