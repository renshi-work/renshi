import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { createStore, useStore } from '@/lib/store'

/**
 * The browser's full screen (CLAUDE.md here): the shown browser fills the window, the sidebar, the session bar and the
 * chat stepping aside. For the launch only and never saved: entering and leaving write no pref and dispatch nothing
 * to the pills, so leaving brings back the layout as it was.
 */
export interface FullScreenHold {
  sessionId: string
  /** The browser it was entered on: another one shown ends it. */
  browserId: BrowserId
  /** The active chat when it was entered: another one ends it. */
  chatId: ChatId
  /** A capture is going to a new chat (main makes it the active one): that one change of chat is followed, not ended on. */
  followChat?: boolean
}

const store = createStore<FullScreenHold | null>(null)
const listeners = new Set<(on: boolean) => void>()

/** Hears every change of the mode (main's menu check, through the workspace). */
export function onFullScreenChange(listener: (on: boolean) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function set(next: FullScreenHold | null) {
  const was = store.get() !== null
  store.set(next)
  if (was !== (next !== null)) for (const listener of [...listeners]) listener(next !== null)
}

export function enterFullScreen(hold: FullScreenHold) {
  set(hold)
}

export function leaveFullScreen() {
  if (store.get()) set(null)
}

export function readFullScreen(): FullScreenHold | null {
  return store.get()
}

/** A capture goes to a new chat, which main makes active: full screen follows that chat instead of ending. */
export function followNextChat() {
  const hold = store.get()
  if (hold && !hold.followChat) store.set({ ...hold, followChat: true })
}

/** Keeps the hold as `fullScreenAfter` says (null leaves). */
export function updateFullScreen(view: FullScreenView) {
  const hold = store.get()
  if (!hold) return
  const next = fullScreenAfter(hold, view)
  if (next === null) set(null)
  else if (next !== hold) store.set(next)
}

/** The hold, for this session only (any session when none is given). */
export function useFullScreen(sessionId?: string): FullScreenHold | null {
  return useStore(store, (hold) => (hold && (sessionId === undefined || hold.sessionId === sessionId) ? hold : null))
}

/** What the screen shows now, as far as full screen cares. `shownBrowser`: the browser on screen (null: another pill, the workspace hidden, the browser gone). */
export interface FullScreenView {
  sessionId: string
  shownBrowser: BrowserId | null
  chatId: ChatId
}

/** Whatever needs another part of the app ends full screen first: another session, another pill or none, another chat. */
export function keepsFullScreen(hold: Pick<FullScreenHold, 'sessionId' | 'browserId' | 'chatId'>, view: FullScreenView): boolean {
  return hold.sessionId === view.sessionId && hold.browserId === view.shownBrowser && hold.chatId === view.chatId
}

/**
 * The hold after the screen changed: the same one while it keeps (`keepsFullScreen`); following a capture's new chat
 * (`followChat`), that chat becomes the hold's; else null (it ends).
 */
export function fullScreenAfter(hold: FullScreenHold, view: FullScreenView): FullScreenHold | null {
  if (keepsFullScreen(hold, view)) return hold
  if (hold.followChat && hold.sessionId === view.sessionId && hold.browserId === view.shownBrowser) {
    return { ...hold, chatId: view.chatId, followChat: false }
  }
  return null
}
