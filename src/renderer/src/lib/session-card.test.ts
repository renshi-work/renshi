import { describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { cardChat, cardStatus, sessionLook, shortAge, turnLength, workingSince } from './session-card'

const NOW = new Date(2026, 11, 9, 15, 0).getTime()
const MIN = 60_000

const chat = (id: string, slot: number, extra: Partial<ChatMeta> = {}): ChatMeta =>
  ({ id: id as ChatId, slot, provider: 'claude', status: 'idle', ...extra }) as ChatMeta

const session = (chats: ChatMeta[], extra: Partial<SessionMeta> = {}): SessionMeta =>
  ({ id: 's', title: 'S', project: '/p', cwd: '/p', createdAt: 0, updatedAt: NOW - 5 * MIN, chats, activeChat: chats[0].id, ...extra }) as SessionMeta

describe('shortAge', () => {
  it('reads now, minutes, hours and days', () => {
    expect(shortAge(NOW - 30_000, NOW)).toBe('now')
    expect(shortAge(NOW - 5 * MIN, NOW)).toBe('5m')
    expect(shortAge(NOW - 3 * 60 * MIN, NOW)).toBe('3h')
    expect(shortAge(NOW - 2 * 24 * 60 * MIN, NOW)).toBe('2d')
  })

  it('gives the day past a week, with the year when it is not this one', () => {
    const nov = new Date(2026, 10, 12, 9).getTime()
    expect(shortAge(nov, NOW)).toBe(new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(nov))
    const last = new Date(2025, 10, 12, 9).getTime()
    expect(shortAge(last, NOW)).toContain('2025')
  })

  it('a time slightly ahead reads now', () => {
    expect(shortAge(NOW + 2000, NOW)).toBe('now')
  })
})

describe('turnLength', () => {
  it('seconds, minutes, then hours and minutes', () => {
    expect(turnLength(38_000)).toBe('38s')
    expect(turnLength(12 * MIN + 30_000)).toBe('12m')
    expect(turnLength(65 * MIN)).toBe('1h 5m')
    expect(turnLength(-5)).toBe('0s')
  })
})

describe('cardStatus', () => {
  it('at rest: the time since the last activity, not since the last update, and no tooltip', () => {
    expect(cardStatus(session([chat('a', 1)], { activityAt: NOW - 3 * 60 * MIN }), NOW)).toEqual({ activity: 'none', text: '3h' })
    expect(cardStatus(session([chat('a', 1)]), NOW)).toEqual({ activity: 'none', text: '5m' })
  })

  it('working: how long the turn has run, "Working" in the tooltip', () => {
    const s = session([chat('a', 1, { status: 'running', turnStartedAt: NOW - 12 * MIN })])
    expect(cardStatus(s, NOW)).toEqual({ activity: 'working', text: '12m', tooltip: 'Working' })
    expect(cardStatus(session([chat('a', 1, { status: 'running', turnStartedAt: NOW - 38_000 })]), NOW).text).toBe('38s')
  })

  it('working without a start: no text, just the dot', () => {
    expect(cardStatus(session([chat('a', 1, { status: 'running' })]), NOW)).toEqual({ activity: 'working', text: '', tooltip: 'Working' })
  })

  it('the user\'s turn: the time on the card, what it waits for in the tooltip', () => {
    const status = (c: Partial<ChatMeta>) => cardStatus(session([chat('a', 1, c)], { activityAt: NOW - 2 * MIN }), NOW)
    expect(status({ status: 'running', waiting: true, waitingFor: 'approval' })).toEqual({ activity: 'waiting', text: '2m', tooltip: 'Needs approval' })
    expect(status({ status: 'running', waiting: true })).toEqual({ activity: 'waiting', text: '2m', tooltip: 'Needs approval' })
    expect(status({ status: 'running', waiting: true, waitingFor: 'question' })).toEqual({ activity: 'question', text: '2m', tooltip: 'Question' })
    expect(status({ status: 'error' })).toEqual({ activity: 'error', text: '2m', tooltip: 'Error' })
    expect(status({ unread: true })).toEqual({ activity: 'finished', text: '2m', tooltip: 'Done' })
    expect(status({ queued: 2, queuePaused: true })).toEqual({ activity: 'paused', text: '2m', tooltip: 'Queue paused' })
  })

  it('a paused queue with nothing in it is at rest', () => {
    expect(cardStatus(session([chat('a', 1, { queued: 0, queuePaused: true })]), NOW).activity).toBe('none')
  })

  it('a chat between two queued messages still works', () => {
    expect(cardStatus(session([chat('a', 1, { unread: true, queued: 1 })]), NOW).activity).toBe('working')
  })
})

describe('cardChat', () => {
  it('speaks about the most urgent open chat', () => {
    const s = session([chat('a', 1, { status: 'running' }), chat('b', 2, { waiting: true, waitingFor: 'question' })])
    expect(cardChat(s).id).toBe('b')
  })

  it('a done chat outranks a working one: it is the user\'s turn', () => {
    const s = session([chat('a', 1, { status: 'running' }), chat('b', 2, { unread: true, provider: 'codex' })])
    expect(cardChat(s).id).toBe('b')
    expect(sessionLook(s)).toBe('finished')
  })

  it('every chat working: working, timed by its own turn', () => {
    const s = session([chat('a', 1, { status: 'running', turnStartedAt: NOW - MIN }), chat('b', 2, { status: 'running' })])
    expect(sessionLook(s)).toBe('working')
    expect(workingSince(s)).toBe(NOW - MIN)
  })

  it('ignores closed chats', () => {
    const s = session([chat('a', 1), chat('b', 2, { status: 'error', closedAt: 1 })])
    expect(sessionLook(s)).toBe('none')
  })

  it('at rest, the active chat', () => {
    const s = session([chat('a', 1), chat('b', 2)], { activeChat: 'b' as ChatId })
    expect(cardChat(s).id).toBe('b')
    expect(workingSince(s)).toBeUndefined()
  })

  it('an approval before a question, a question before an error', () => {
    expect(cardChat(session([chat('a', 1, { waiting: true, waitingFor: 'question' }), chat('b', 2, { waiting: true, waitingFor: 'approval' })])).id).toBe('b')
    expect(cardChat(session([chat('a', 1, { status: 'error' }), chat('b', 2, { waiting: true, waitingFor: 'question' })])).id).toBe('b')
  })

  it('breaks a tie with the active chat, else the lowest slot', () => {
    const errors = [chat('a', 1), chat('b', 2, { status: 'error' }), chat('c', 3, { status: 'error' })]
    expect(cardChat(session(errors, { activeChat: 'c' as ChatId })).id).toBe('c')
    expect(cardChat(session(errors)).id).toBe('b')
  })
})
