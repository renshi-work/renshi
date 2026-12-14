import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import {
  enterFullScreen,
  fullScreenDot,
  followNextChat,
  fullScreenAfter,
  keepsFullScreen,
  leaveFullScreen,
  markFullScreenNews,
  newsAfter,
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
  const held = { ...hold, news: false }
  it('keeps the same hold while nothing changed', () => {
    expect(fullScreenAfter(held, { sessionId: 's1', shownBrowser: b1, chatId: c1 })).toBe(held)
  })
  it("ends on another chat, unless it follows a capture's new chat, which becomes its chat, marked new", () => {
    expect(fullScreenAfter(held, { sessionId: 's1', shownBrowser: b1, chatId: c2 })).toBeNull()
    const following = { ...held, followChat: true }
    expect(fullScreenAfter(following, { sessionId: 's1', shownBrowser: b1, chatId: c2 })).toEqual({ ...held, chatId: c2, news: true, followChat: false })
  })
  it('following a chat still ends on another browser or session', () => {
    const following = { ...held, followChat: true }
    expect(fullScreenAfter(following, { sessionId: 's1', shownBrowser: null, chatId: c2 })).toBeNull()
    expect(fullScreenAfter(following, { sessionId: 's2', shownBrowser: b1, chatId: c2 })).toBeNull()
  })
})

describe('fullScreenDot', () => {
  it('shows the most urgent: waiting, then working, then something new', () => {
    expect(fullScreenDot({ waiting: true, working: true, news: true })).toBe('waiting')
    expect(fullScreenDot({ waiting: false, working: true, news: true })).toBe('working')
    expect(fullScreenDot({ waiting: false, working: false, news: true })).toBe('new')
    expect(fullScreenDot({ waiting: false, working: false, news: false })).toBeNull()
  })
})

describe('newsAfter', () => {
  const rest = { running: false, attached: 1, pills: 2 }
  it('is news when the chat stops, gets an attachment or a pill is added', () => {
    expect(newsAfter({ ...rest, running: true }, rest)).toBe(true)
    expect(newsAfter(rest, { ...rest, attached: 2 })).toBe(true)
    expect(newsAfter(rest, { ...rest, pills: 3 })).toBe(true)
  })
  it('is not when the chat starts, nothing changes or something goes', () => {
    expect(newsAfter(rest, { ...rest, running: true })).toBe(false)
    expect(newsAfter(rest, rest)).toBe(false)
    expect(newsAfter(rest, { ...rest, attached: 0, pills: 1 })).toBe(false)
  })
})

describe('the store', () => {
  it('enters without news, marks news, leaves, and tells its listeners only of a change of mode', () => {
    const heard: boolean[] = []
    const stop = onFullScreenChange((on) => heard.push(on))
    enterFullScreen(hold)
    expect(readFullScreen()).toEqual({ ...hold, news: false })
    markFullScreenNews()
    expect(readFullScreen()?.news).toBe(true)
    followNextChat()
    expect(readFullScreen()?.followChat).toBe(true)
    leaveFullScreen()
    leaveFullScreen()
    expect(readFullScreen()).toBeNull()
    expect(heard).toEqual([true, false])
    stop()
  })
})
