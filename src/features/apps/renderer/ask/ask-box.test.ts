import { describe, expect, it, vi } from 'vitest'
import type { AppObject } from '../../shared'
import type { FrameChat } from '../../shared/frame'
import { askKey, canAsk, defaultTarget, lastTarget, LAST_TARGET_KEY, rememberTarget, sendAsk, type AskPorts } from './ask-box'

const chat = (id: string, session: string, onScreen = false): FrameChat => ({ id, name: `Chat ${id}`, session, project: 'Acme', status: 'idle', onScreen })
const chats = [chat('c1', 's1'), chat('c2', 's2'), chat('c3', 's2', true)]
const object = { app: { id: 'vqa/mail', name: 'Mail' }, item: { title: 'Search: invoice' } } as unknown as AppObject

const memory = () => {
  const kept = new Map<string, string>()
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
}

describe('Ask agent box', () => {
  it('sends first to the chat beside the page, else the last one still in progress, else a new session', () => {
    expect(defaultTarget(chats, 's2', null)).toBe('c3')
    expect(defaultTarget(chats, 's1', 'c2')).toBe('c1')
    expect(defaultTarget(chats, undefined, 'c2')).toBe('c2')
    expect(defaultTarget(chats, undefined, 'gone')).toBe('new')
    expect(defaultTarget([], 's1', null)).toBe('new')
  })

  it('remembers the chat it last sent to, never a new session', () => {
    const storage = memory()
    rememberTarget('new', storage)
    expect(lastTarget(storage)).toBeNull()
    rememberTarget('c2', storage)
    expect(storage.getItem(LAST_TARGET_KEY)).toBe('c2')
    expect(lastTarget({ getItem: () => { throw new Error('no storage') } })).toBeNull()
  })

  it('reads its keys: Enter sends, ⌘Enter (Ctrl+Enter off macOS) to a new session, ⇧Enter a new line, Esc closes', () => {
    const key = (k: string, more: object = {}) => ({ key: k, shiftKey: false, ...more })
    expect(askKey(key('Enter'), true)).toBe('send')
    expect(askKey(key('Enter', { metaKey: true }), true)).toBe('sendNew')
    expect(askKey(key('Enter', { ctrlKey: true }), false)).toBe('sendNew')
    expect(askKey(key('Enter', { ctrlKey: true }), true)).toBe('send')
    expect(askKey(key('Enter', { shiftKey: true }), true)).toBeNull()
    expect(askKey(key('Enter', { isComposing: true }), true)).toBeNull()
    expect(askKey(key('Escape'), true)).toBe('close')
    expect(askKey(key('a'), true)).toBeNull()
    expect(canAsk('  ', false)).toBe(false)
    expect(canAsk('', true)).toBe(true)
    expect(canAsk('why?', false)).toBe(true)
  })

  it('sends the words with the item to a chat, or without it once its pill is removed', async () => {
    const ports: AskPorts = { ask: vi.fn(async () => {}), start: vi.fn(async () => 's9'), activeChat: () => 'c9' }
    const item = vi.fn(async () => object)
    await expect(sendAsk(ports, { item }, 'c2', chats, ' why? ', true)).resolves.toEqual({ session: 's2', chat: 'c2' })
    expect(ports.ask).toHaveBeenCalledWith('c2', object, 'why?')
    await sendAsk(ports, { item }, 'c2', chats, 'and this', false)
    expect(ports.ask).toHaveBeenLastCalledWith('c2', null, 'and this')
    expect(item).toHaveBeenCalledTimes(1)
    await expect(sendAsk(ports, { item }, 'gone', chats, 'x', false)).rejects.toThrow('no longer in progress')
  })

  it('starts a new session sent at once, and says nothing went when it was dismissed', async () => {
    const start = vi.fn<AskPorts['start']>(async () => 's9')
    const ports: AskPorts = { ask: vi.fn(async () => {}), start, activeChat: (s) => (s === 's9' ? 'c9' : undefined) }
    await expect(sendAsk(ports, { item: async () => object }, 'new', chats, 'summarize', true)).resolves.toEqual({ session: 's9', chat: 'c9' })
    expect(start).toHaveBeenCalledWith([object], { prompt: 'summarize', send: true })
    start.mockResolvedValueOnce(undefined)
    await expect(sendAsk(ports, { item: async () => object }, 'new', chats, 'x', false)).resolves.toBeNull()
  })
})
