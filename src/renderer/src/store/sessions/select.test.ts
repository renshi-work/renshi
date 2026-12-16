import { describe, expect, it } from 'vitest'
import { reduce, type ChatData, type ChatId, type SessionData, type SessionMeta, type SessionsState, type StoreEvent } from './reduce'
import { attachedKey, contextUsageKey, parseAttachedKey, permissionsKey, selectChatPart, selectSessionList, shareMeta, selectBrowsers, selectMovable, selectOpenMeta, waitingChats, waitingChatsKey, waitingElsewhere, waitingKey } from './select'

const A = 'a-1' as ChatId
const B = 'a-2' as ChatId

const chatMeta = (id: ChatId, slot: number, permissionMode = 'ask') => ({ id, slot, name: `Chat ${slot}`, status: 'idle', permissionMode })
const meta = (title = 'Session'): SessionMeta =>
  ({ id: 's1', title, project: '/p', cwd: '/p', chats: [chatMeta(A, 1), chatMeta(B, 2)], activeChat: A }) as unknown as SessionMeta
const chat = (): ChatData => ({ items: [], permissions: [], attached: [], queue: [], queuePaused: false, background: [] })
function opened(title?: string): SessionsState {
  const open: SessionData = { meta: meta(title), findings: [], artifacts: [], agentArtifacts: [], comments: [], fileComments: [], chats: { [A]: chat(), [B]: chat() }, browsers: {} }
  return { list: [open.meta], open }
}
const item = (id: string) => ({ type: 'chats:item', sessionId: 's1', chatId: B, item: { id, kind: 'assistant', text: id, ts: 1 } }) as unknown as StoreEvent
const permission = (chatId: ChatId, id: string, extra = {}) =>
  ({ type: 'chats:permission', sessionId: 's1', chatId, request: { id, sessionId: 's1', chatId, toolName: 'Bash', input: {}, canAlwaysAllow: true, ...extra } }) as unknown as StoreEvent

describe('narrow selectors of the session on screen', () => {
  it('a streamed item leaves the meta, the browsers, the waiting key and movable as they were', () => {
    const state = opened()
    const next = reduce(state, item('i1'))
    expect(next.open).not.toBe(state.open)
    expect(selectOpenMeta(next)).toBe(selectOpenMeta(state))
    expect(selectBrowsers(next)).toBe(selectBrowsers(state))
    expect(waitingKey(next)).toBe(waitingKey(state))
    expect(selectMovable(next)).toBe(selectMovable(state))
  })

  it("a streamed item leaves each of the chat's other parts as it was, so its composer does not re-render", () => {
    const state = opened()
    const next = reduce(state, item('i1'))
    expect(next.open!.chats[B].items).not.toBe(state.open!.chats[B].items)
    for (const part of ['permissions', 'attached', 'queue', 'queuePaused', 'background'] as const) {
      expect(selectChatPart(B, part)(next)).toBe(selectChatPart(B, part)(state))
    }
    expect(selectChatPart(B, 'permissions')(reduce(state, permission(B, 'p1')))).not.toBe(selectChatPart(B, 'permissions')(state))
    expect(selectChatPart('none' as ChatId, 'queue')({ list: [], open: null })).toBeUndefined()
  })

  it('a permission asked in another chat changes the waiting key; in the active chat it does not', () => {
    const state = opened()
    expect(waitingKey(reduce(state, permission(A, 'p1')))).toBe(waitingKey(state))
    const asked = reduce(state, permission(B, 'p2'))
    expect(waitingKey(asked)).not.toBe(waitingKey(state))
    expect(waitingElsewhere(asked.open!.meta, asked.open!.chats).map((w) => [w.chat.id, w.request.id])).toEqual([[B, 'p2']])
    const resolved = reduce(asked, { type: 'chats:permissionResolved', sessionId: 's1', chatId: B, requestId: 'p2' } as unknown as StoreEvent)
    expect(waitingKey(resolved)).toBe(waitingKey(state))
  })

  it('waitingChats lists every waiting chat, the active one first, and leaves Full access approvals out', () => {
    const state = opened()
    const both = reduce(reduce(state, permission(B, 'p2')), permission(A, 'p1'))
    expect(waitingChats(both.open!.meta, both.open!.chats).map((w) => [w.chat.id, w.request.id])).toEqual([
      [A, 'p1'],
      [B, 'p2']
    ])
    expect(waitingChatsKey(both)).toBe(`${A}:p1|${B}:p2`)
    both.open!.meta.chats[0].permissionMode = 'bypass'
    expect(waitingChats(both.open!.meta, both.open!.chats).map((w) => w.chat.id)).toEqual([B])
    const asked = reduce(both, permission(A, 'p3', { questions: [{ question: 'Which?' }] }))
    expect(waitingChats(asked.open!.meta, asked.open!.chats).map((w) => w.chat.id)).toEqual([A, B])
    expect(waitingChatsKey(state)).toBe('')
  })

  it('a Full access chat waits only on questions and keys, not approvals', () => {
    const state = opened()
    state.open!.meta.chats[1].permissionMode = 'bypass'
    expect(waitingKey(reduce(state, permission(B, 'p1')))).toBe('')
    expect(waitingKey(reduce(state, permission(B, 'p2', { questions: [{ question: 'Which?' }] })))).toBe(`${B}:p2`)
  })

  it('movable stays a boolean: a user message makes it false', () => {
    const state = opened('New session')
    state.open!.meta.chats.splice(1)
    expect(selectMovable(state)).toBe(true)
    const sent = reduce(state, { ...(item('u1') as object), item: { id: 'u1', kind: 'user', text: 'hi', ts: 1 } } as unknown as StoreEvent)
    expect(selectMovable(sent)).toBe(false)
    expect(selectMovable({ list: [], open: null })).toBe(false)
  })

  it('the permissions key (the waiting dots of the browsers) changes on a permission in any chat, not on an item', () => {
    const state = opened()
    expect(permissionsKey(reduce(state, item('i1')))).toBe(permissionsKey(state))
    const asked = reduce(state, permission(A, 'p1'))
    expect(permissionsKey(asked)).not.toBe(permissionsKey(state))
    expect(permissionsKey(reduce(asked, item('i2')))).toBe(permissionsKey(asked))
  })

  it("a meta that only moves a chat's context usage keeps the meta and the list the screens read", () => {
    const state = opened()
    const usage = (used: number) => {
      const m = structuredClone(state.open!.meta)
      m.chats[0].contextUsage = { used, window: 200_000 }
      return { type: 'sessions:meta', meta: m } as unknown as StoreEvent
    }
    const first = reduce(state, usage(1000))
    const second = reduce(first, usage(2000))
    expect(second.open!.meta).not.toBe(first.open!.meta)
    expect(selectOpenMeta(second)).toBe(selectOpenMeta(first))
    expect(selectSessionList(second)).toBe(selectSessionList(first))
    expect(selectOpenMeta(second)!.chats[0]).not.toHaveProperty('contextUsage')
    // Only the ring follows it.
    expect(contextUsageKey(A)(second)).toBe('2000/200000')
    expect(contextUsageKey(B)(second)).toBe('')
  })

  it('shareMeta keeps the objects of the last meta wherever nothing changed', () => {
    const last = shareMeta(undefined, meta())
    const renamed = structuredClone(meta())
    renamed.chats[1].name = 'Renamed'
    const next = shareMeta(last, renamed)
    expect(next).not.toBe(last)
    expect(next.chats[0]).toBe(last.chats[0])
    expect(next.chats[1]).not.toBe(last.chats[1])
    expect(next.chats[1].name).toBe('Renamed')
    expect(shareMeta(next, structuredClone(renamed))).toBe(next)
  })
})

describe('attachedKey', () => {
  it('reads back every chat with its attached ids, in order, an empty chat too', () => {
    const state = opened()
    state.open!.chats[A] = { ...state.open!.chats[A], attached: ['r2', 'r1'] }
    expect(parseAttachedKey(attachedKey(state))).toEqual([
      { id: A, attached: ['r2', 'r1'] },
      { id: B, attached: [] }
    ])
  })

  it('is empty with no session open', () => {
    expect(attachedKey({ list: [], open: null })).toBe('')
    expect(parseAttachedKey('')).toEqual([])
  })

  it('a streamed item leaves it as it was; an attachment changes it', () => {
    const state = opened()
    expect(attachedKey(reduce(state, item('i1')))).toBe(attachedKey(state))
    const next = reduce(state, { type: 'attachables:changed', sessionId: 's1', artifacts: [], attached: { [B]: ['r1'] } } as unknown as StoreEvent)
    expect(attachedKey(next)).not.toBe(attachedKey(state))
  })
})
