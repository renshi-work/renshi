import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import {
  enterFullScreen,
  followNextChat,
  fullScreenAfter,
  keepsFullScreen,
  leaveFullScreen,
  onFullScreenChange,
  readFullScreen
} from './full-screen'

const b1 = 'b1' as BrowserId
const b2 = 'b2' as BrowserId
const c1 = 'c1' as ChatId
const c2 = 'c2' as ChatId
const hold = { sessionId: 's1', browserId: b1, chatId: c1 }

describe('keepsFullScreen', () => {
  it('holds for the same session, browser and chat', () => {
    expect(keepsFullScreen(hold, { sessionId: 's1', shownBrowser: b1, chatId: c1 })).toBe(true)
  })

  it('ends on another session, another browser, no browser shown or another chat', () => {
    expect(keepsFullScreen(hold, { sessionId: 's2', shownBrowser: b1, chatId: c1 })).toBe(false)
    expect(keepsFullScreen(hold, { sessionId: 's1', shownBrowser: b2, chatId: c1 })).toBe(false)
    // Another pill, the workspace hidden or the browser gone: no browser on screen.
    expect(keepsFullScreen(hold, { sessionId: 's1', shownBrowser: null, chatId: c1 })).toBe(false)
    expect(keepsFullScreen(hold, { sessionId: 's1', shownBrowser: b1, chatId: c2 })).toBe(false)
  })
})

describe('fullScreenAfter', () => {
  it('keeps the same hold while nothing changed', () => {
    expect(fullScreenAfter(hold, { sessionId: 's1', shownBrowser: b1, chatId: c1 })).toBe(hold)
  })
  it("ends on another chat, unless it follows a capture's new chat, which becomes its chat", () => {
    expect(fullScreenAfter(hold, { sessionId: 's1', shownBrowser: b1, chatId: c2 })).toBeNull()
    const following = { ...hold, followChat: true }
    expect(fullScreenAfter(following, { sessionId: 's1', shownBrowser: b1, chatId: c2 })).toEqual({ ...hold, chatId: c2, followChat: false })
  })
  it('following a chat still ends on another browser or session', () => {
    const following = { ...hold, followChat: true }
    expect(fullScreenAfter(following, { sessionId: 's1', shownBrowser: null, chatId: c2 })).toBeNull()
    expect(fullScreenAfter(following, { sessionId: 's2', shownBrowser: b1, chatId: c2 })).toBeNull()
  })
})

describe('the store', () => {
  it('enters, leaves, and tells its listeners only of a change of mode', () => {
    const heard: boolean[] = []
    const stop = onFullScreenChange((on) => heard.push(on))
    enterFullScreen(hold)
    expect(readFullScreen()).toEqual(hold)
    followNextChat()
    expect(readFullScreen()?.followChat).toBe(true)
    leaveFullScreen()
    leaveFullScreen()
    expect(readFullScreen()).toBeNull()
    expect(heard).toEqual([true, false])
    stop()
  })
})
