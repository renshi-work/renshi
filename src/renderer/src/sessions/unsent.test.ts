import '@/test-window-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSONContent } from '@tiptap/react'
import type { ChatId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'

// The messages of the new session pages: which one a project keeps, and what a Send that fails gives back.

const { send, stopRecording, toasts, screen } = vi.hoisted(() => ({
  send: vi.fn(),
  stopRecording: vi.fn(),
  toasts: [] as unknown[][],
  screen: { open: null as string | null, browsers: [] as Array<{ id: string; recording: boolean }> }
}))
vi.mock('@/lib/clients', () => ({ chatsClient: { send } }))
vi.mock('@/lib/report', () => ({ showError: (title: string, err: Error) => void toasts.push([title, err.message]) }))
vi.mock('../../../features/captures/renderer', () => ({ stopRecording }))
vi.mock('@/store/sessions/hooks', () => ({
  readOpenSession: () =>
    screen.open
      ? {
          meta: { id: screen.open, browsers: screen.browsers.map(({ id }) => ({ id })) },
          browsers: Object.fromEntries(screen.browsers.map(({ id, recording }) => [id, { recording }]))
        }
      : null
}))
const { messageThen, unsent, unsentOf } = await import('./unsent')
const { drafts, onDraftPut } = await import('@/chat/chats')
const { textDoc, partsToDoc, docToParts } = await import('@/chat/composer/message-editor')

const chat = (id: string) => `${id}-c1` as ChatId
const meta = (id: string, project = '/p1') => ({ id, project, activeChat: chat(id) }) as SessionMeta
const page = { id: 'a', chatId: chat('a'), name: 'shop' }
const words = (doc: JSONContent | undefined) => doc && docToParts(doc)

beforeEach(() => {
  for (const id of ['a', 'b', 'c']) unsent.forget(id)
  drafts.clear()
  toasts.length = 0
  screen.open = 'a'
  screen.browsers = []
  send.mockReset()
  stopRecording.mockReset()
})

describe('unsentOf', () => {
  it('keeps the latest failure first, then the page opened last; never an empty one or one being sent', () => {
    const of = (id: string, at: number, more = {}) => ({ id, chatId: chat(id), project: '/p1', at, ...more })
    const list = [of('old', 1), of('new', 2), of('empty', 9), of('sent', 10, { sending: true as const }), { ...of('other', 11), project: '/p2' }]
    const written = (u: { chatId: ChatId }) => u.chatId !== chat('empty')
    expect(unsentOf(list, '/p1', written)?.id).toBe('new')
    expect(unsentOf([...list, of('failed', 0, { failed: 3 }), of('failed later', 0, { failed: 4 })], '/p1', written)?.id).toBe('failed later')
    expect(unsentOf(list, '/p3', written)).toBeUndefined()
  })
})

describe('messageThen', () => {
  const pill = (id: string) => ({ artifactId: id })
  const doc = (...parts: Array<{ text: string } | { artifactId: string }>) => partsToDoc(parts, () => 'x')
  it('the message, then what was typed since on its own lines; a pill in both once', () => {
    const message = doc({ text: 'Look at ' }, pill('a'))
    expect(messageThen(message, undefined)).toBe(message)
    expect(messageThen(message, textDoc('  '))).toBe(message)
    expect(messageThen(message, doc(pill('a')))).toBe(message)
    expect(docToParts(messageThen(message, doc({ text: 'And this ' }, pill('b'), pill('a'))))).toEqual([{ text: 'Look at ' }, pill('a'), { text: '\nAnd this ' }, pill('b')])
  })
})

describe('send', () => {
  it('a session created: no longer unsent, its box kept for the next message', async () => {
    unsent.add(meta('a'))
    let answer = () => {}
    send.mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)))
    const sending = unsent.send(page, textDoc('Hello'), [{ text: 'Hello' }], 'message_box')
    expect(unsent.sending('a')).toBe(true)
    drafts.set(chat('a'), textDoc('Next'))
    expect(unsent.of('/p1')).toBeUndefined()
    expect(unsent.blank()).toEqual([])
    answer()
    expect(await sending).toBe(true)
    expect(send).toHaveBeenCalledWith(chat('a'), [{ text: 'Hello' }], 'message_box')
    expect(unsent.has('a')).toBe(false)
    expect(words(drafts.get(chat('a')))).toEqual([{ text: 'Next' }])
  })

  it('a failure gives the message back before what was typed since, for a composer on screen or not', async () => {
    unsent.add(meta('a'))
    const put = vi.fn()
    const off = onDraftPut(put)
    send.mockImplementation(async () => {
      drafts.set(chat('a'), textDoc('Typed since'))
      throw new Error('fatal: no space')
    })
    expect(await unsent.send(page, textDoc('Hello'), [{ text: 'Hello' }], 'message_box')).toBe(false)
    expect(words(drafts.get(chat('a')))).toEqual([{ text: 'Hello\nTyped since' }])
    expect(put).toHaveBeenCalledWith(chat('a'), drafts.get(chat('a')))
    expect(unsent.of('/p1')).toMatchObject({ id: 'a', error: 'fatal: no space' })
    expect(toasts).toEqual([])
    unsent.clearError('a')
    expect(unsent.of('/p1')?.error).toBeUndefined()
    off()
  })

  it('stops the recordings in the page browsers first, whatever sends: an app button too', async () => {
    unsent.add(meta('a'))
    screen.browsers = [{ id: 'b1', recording: true }, { id: 'b2', recording: false }]
    const order: string[] = []
    stopRecording.mockImplementation(async (id: string) => void order.push(`stop ${id}`))
    send.mockImplementation(async () => void order.push('send'))
    expect(await unsent.send(page, textDoc('Hello'), [{ text: 'Hello' }], 'app_button')).toBe(true)
    expect(order).toEqual(['stop b1', 'send'])
  })

  it('a failure while the user is elsewhere is said in a toast', async () => {
    unsent.add(meta('a'))
    screen.open = 'other'
    send.mockRejectedValue(new Error('fatal: no space'))
    await unsent.send(page, textDoc('Hello'), [{ text: 'Hello' }], 'message_box')
    expect(toasts).toEqual([['Could not start a session in shop', 'fatal: no space']])
    expect(unsent.of('/p1')?.id).toBe('a')
  })
})

it('a page moved to another project keeps its message; forgotten, its words go', () => {
  unsent.add(meta('a'))
  drafts.set(chat('a'), textDoc('Hello'))
  unsent.add(meta('a', '/p2'))
  expect(unsent.of('/p1')).toBeUndefined()
  expect(unsent.of('/p2')?.id).toBe('a')
  unsent.forget('a')
  expect(drafts.size).toBe(0)
})

it('a page with a view or a browser open is kept like one with words, its box empty; Files alone is not', async () => {
  const { dispatchPills } = await import('@/workspace/pills')
  unsent.add(meta('b'))
  expect(unsent.blank()).toEqual(['b'])
  dispatchPills('b', { type: 'open', key: 'tab:files' })
  expect([unsent.blank(), unsent.kept('b')]).toEqual([['b'], false])
  for (const key of ['browser:b1', 'app:linear:issues'] as const) {
    dispatchPills('b', { type: 'open', key })
    expect([unsent.blank(), unsent.kept('b'), unsent.written('b'), unsent.of('/p1')?.id]).toEqual([[], true, false, 'b'])
    dispatchPills('b', { type: 'close', key })
    expect(unsent.blank()).toEqual(['b'])
  }
})
