import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Clip } from './types'

/** What `clipBrowserFate` reads: the session's open browsers, the chat the clip would go with, the project's identities. */
export interface ClipFateInput {
  /** The session's open browsers and the chat driving each (none: the user's own). */
  browsers: readonly { id: BrowserId; driver?: ChatId }[]
  /** The chat whose next message holds the clip; `profile`: it runs with a profile (else no browser tools). */
  chat: { id: ChatId; profile: boolean }
  /** The BrowserIdentity ids given to the session's project. */
  projectIdentities: readonly string[]
}

/**
 * What sending a clip does with its browser (the plan's "The browser goes with the message"):
 * - `give`: the chat is given the browser; `identityNotGiven`: its identity (a BrowserIdentity id) is not the project's,
 *   so the agent gets this one browser only;
 * - `has`: the chat already drives it, nothing changes;
 * - `kept`: another chat (`driver`) drives it and keeps it;
 * - `closed`: it closed since, the page details go alone;
 * - `noTools`: the chat runs with "No profile", which cannot drive a browser.
 */
export type ClipBrowserFate =
  | { fate: 'give'; identityNotGiven?: string }
  | { fate: 'has' }
  | { fate: 'kept'; driver: ChatId }
  | { fate: 'closed' }
  | { fate: 'noTools' }

export function clipBrowserFate(clip: Pick<Clip, 'browser'>, { browsers, chat, projectIdentities }: ClipFateInput): ClipBrowserFate {
  const browser = browsers.find((b) => b.id === clip.browser.id)
  if (!browser) return { fate: 'closed' }
  if (browser.driver === chat.id) return { fate: 'has' }
  if (browser.driver) return { fate: 'kept', driver: browser.driver }
  if (!chat.profile) return { fate: 'noTools' }
  const identity = clip.browser.identity
  return identity && !projectIdentities.includes(identity) ? { fate: 'give', identityNotGiven: identity } : { fate: 'give' }
}
