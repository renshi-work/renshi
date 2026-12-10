import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId, SessionData, SessionMeta } from './reduce'

const clients = vi.hoisted(() => ({
  sessions: { list: vi.fn(), activate: vi.fn(), get: vi.fn() },
  chats: { activate: vi.fn(), get: vi.fn() }
}))
const shown = vi.hoisted(() => vi.fn())

vi.mock('@/lib/clients', () => ({
  sessionsClient: clients.sessions,
  chatsClient: clients.chats,
  appEvents: () => () => {}
}))
vi.mock('@/lib/report', () => ({ showError: shown, ignore: () => {} }))

const { openSession, sessionStore } = await import('./store')

const chatId = (id: string) => id as ChatId
const meta = (id: string, chats: string[] = []): SessionMeta =>
  ({ id, title: id, chats: chats.map((c, i) => ({ id: chatId(c), name: c, slot: i + 1 })) }) as unknown as SessionMeta
const session = (id: string, chats: string[] = [], loaded: string[] = chats): SessionData =>
  ({ meta: meta(id, chats), chats: Object.fromEntries(loaded.map((c) => [c, { items: [] }])) }) as unknown as SessionData

beforeEach(() => {
  vi.useFakeTimers()
  clients.sessions.list.mockResolvedValue([])
  clients.sessions.activate.mockResolvedValue(undefined)
  clients.chats.activate.mockResolvedValue(undefined)
  sessionStore.set((s) => ({ ...s, open: null }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('openSession', () => {
  it('rejects when main cannot send the session, and the next one still lands', async () => {
    clients.sessions.get.mockRejectedValueOnce(new Error('No such session'))
    await expect(openSession('gone')).rejects.toThrow('No such session')
    expect(sessionStore.get().open).toBeNull()

    clients.sessions.get.mockResolvedValueOnce(session('next'))
    await openSession('next')
    expect(sessionStore.get().open?.meta.id).toBe('next')
  })

  it('rejects when the session no longer exists (main answers null)', async () => {
    clients.sessions.get.mockResolvedValueOnce(null)
    await expect(openSession('deleted')).rejects.toThrow()
    expect(sessionStore.get().open).toBeNull()
  })

  it('a failure of a session the user already left is dropped, not thrown', async () => {
    let fail!: (err: Error) => void
    clients.sessions.get.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)))
    const first = openSession('left')
    await vi.advanceTimersByTimeAsync(0)
    clients.sessions.get.mockResolvedValueOnce(session('now'))
    await openSession('now')
    fail(new Error('late'))
    await expect(first).resolves.toBeUndefined()
    expect(sessionStore.get().open?.meta.id).toBe('now')
  })
})

describe('chats opened after the session loaded', () => {
  it('a chat whose state failed to load is asked again and lands', async () => {
    clients.sessions.get.mockResolvedValueOnce(session('s', ['c1'], []))
    clients.chats.get.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce({ items: [] })
    sessionStore.subscribe(() => {})
    await openSession('s')
    await vi.advanceTimersByTimeAsync(0)
    expect(sessionStore.get().open?.chats[chatId('c1')]).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1000)
    expect(clients.chats.get).toHaveBeenCalledTimes(2)
    expect(sessionStore.get().open?.chats[chatId('c1')]).toEqual({ items: [] })
    expect(shown).not.toHaveBeenCalled()
  })

  it('after three retries (1 s, 2 s, 4 s) it gives up and says so', async () => {
    clients.sessions.get.mockResolvedValueOnce(session('t', ['c2'], []))
    clients.chats.get.mockRejectedValue(new Error('broken'))
    await openSession('t')
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000)
    expect(clients.chats.get).toHaveBeenCalledTimes(4)
    expect(shown).toHaveBeenCalledTimes(1)
    expect(shown.mock.calls[0][0]).toBe('Could not load c2')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(clients.chats.get).toHaveBeenCalledTimes(4)
  })
})
