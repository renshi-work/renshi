import { describe, expect, it, vi } from 'vitest'
import type { MessageSource } from '../../shared/contracts/chats'
import type { ChatId } from '../../shared/core/ids'
import type { ChatData, ChatMeta, NewChatOptions } from '../../shared/core/sessions'
import { chatsHandlers, type ChatHandle, type ChatsHandlersDeps, type ChatsManager } from './chats'

const A = 's1-c1' as ChatId
const B = 's1-c2' as ChatId

interface FakeChat extends ChatHandle {
  id: ChatId
}

const EMAIL = { key: 'TEST_EMAIL', scope: 'project' as const }

function fakeChat(id: ChatId): FakeChat {
  return {
    id,
    meta: { id } as ChatMeta,
    state: () => ({ items: [] }) as unknown as ChatData,
    configure: vi.fn(() => false),
    commands: async () => [],
    context: async () => ({}) as never,
    rename: vi.fn(),
    send: vi.fn(async () => {}),
    interrupt: vi.fn(async () => {}),
    resumeQueue: vi.fn(),
    sendQueuedNow: vi.fn(async () => {}),
    removeQueued: vi.fn(),
    editQueued: vi.fn(),
    stopBackgroundTask: vi.fn(async () => {}),
    stopSubagent: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    continueWithVariables: vi.fn(async () => {})
  }
}

function handlersWith(patch: Partial<ChatsHandlersDeps<FakeChat>> = {}) {
  const owner = {
    placeChanging: false,
    closeChat: vi.fn(async () => ({ deleted: false })),
    activateChat: vi.fn(),
    newChat: vi.fn((_options: NewChatOptions) => ({ chat: chats.get(B)!, created: true })),
    reopenChat: vi.fn(),
    deleteChat: vi.fn(async () => {}),
    branchChat: vi.fn(async () => chats.get(B)!)
  }
  const chats = new Map<ChatId, FakeChat>([
    [A, fakeChat(A)],
    [B, fakeChat(B)]
  ])
  const manager: ChatsManager<FakeChat> = {
    chat(id) {
      const chat = chats.get(id)
      if (!chat) throw new Error('That chat is closed or no longer exists.')
      return chat
    },
    chatSession(id) {
      if (!chats.has(id)) throw new Error('That chat is closed or no longer exists.')
      return owner
    },
    findChat: (id) => chats.get(id),
    sessionOfChat: () => owner,
    session: () => owner
  }
  const deps: ChatsHandlersDeps<FakeChat> = {
    manager: () => manager,
    defaultProvider: () => 'claude',
    telemetryProfile: (id) => (id?.startsWith('builtin:') ? id : 'custom'),
    track: vi.fn(),
    ...patch
  }
  return { handlers: chatsHandlers(deps), deps, owner, chat: (id: ChatId) => chats.get(id)! }
}

describe('chatsHandlers', () => {
  it('sends parts as they are and a string as one text part, counting each message with its source', async () => {
    const { handlers, deps, chat } = handlersWith()
    await handlers.send(A, 'Looks good', 'branch_action')
    await handlers.send(A, 'Fix it', 'app_start')
    await handlers.send(A, [{ text: 'See ' }, { artifactId: 'x1' }], 'composer')
    expect(vi.mocked(chat(A).send).mock.calls).toEqual([[[{ text: 'Looks good' }]], [[{ text: 'Fix it' }]], [[{ text: 'See ' }, { artifactId: 'x1' }]]])
    expect(vi.mocked(deps.track).mock.calls).toEqual([
      ['message_sent', { source: 'branch_action' }],
      ['message_sent', { source: 'app_start' }],
      ['message_sent', { source: 'composer' }]
    ])
  })

  it('counts a message with no source, or one outside the list, without a source', async () => {
    const { handlers, deps } = handlersWith()
    await handlers.send(A, 'Hi', undefined as unknown as MessageSource)
    await handlers.send(A, 'Hi', 'https://example.com' as MessageSource)
    expect(vi.mocked(deps.track).mock.calls).toEqual([['message_sent', undefined], ['message_sent', undefined]])
  })

  it('refuses a message while the session changes its environment or branch, counting nothing', () => {
    const { handlers, deps, owner, chat } = handlersWith()
    owner.placeChanging = true
    expect(() => handlers.send(A, 'Hi', 'composer')).toThrow('The session is still changing its environment or branch. Send again in a moment.')
    expect(chat(A).send).not.toHaveBeenCalled()
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('refuses to carry on with variables while the session changes its environment or branch', () => {
    const { handlers, owner, chat } = handlersWith()
    owner.placeChanging = true
    expect(() => handlers.continueWithVariables(A, [EMAIL])).toThrow('still changing its environment')
    expect(chat(A).continueWithVariables).not.toHaveBeenCalled()
  })

  it('carries on with the names of the variables entered, which is no message sent', async () => {
    const { handlers, deps, chat } = handlersWith()
    await handlers.continueWithVariables(A, [EMAIL])
    expect(chat(A).continueWithVariables).toHaveBeenCalledWith([EMAIL])
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('counts nothing for a message the chat refuses', async () => {
    const { handlers, deps, chat } = handlersWith()
    vi.mocked(chat(A).send).mockRejectedValueOnce(new Error('Write a message or attach something first.'))
    await expect(handlers.send(A, [{ artifactId: 'gone' }], 'composer')).rejects.toThrow('Write a message or attach something first.')
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('counts a retry only once the chat accepts it', async () => {
    const { handlers, deps, chat } = handlersWith()
    vi.mocked(chat(A).retry).mockRejectedValueOnce(new Error('That message is no longer in this chat.'))
    await expect(handlers.retry(A, 'i1')).rejects.toThrow('That message is no longer in this chat.')
    expect(() => handlers.retry('s1-c9' as ChatId, 'i1')).toThrow('That chat is closed or no longer exists.')
    expect(deps.track).not.toHaveBeenCalled()
    await handlers.retry(A, 'i1')
    expect(deps.track).toHaveBeenCalledWith('message_retried')
  })

  it('counts nothing for a message to a closed chat', () => {
    const { handlers, deps } = handlersWith()
    expect(() => handlers.send('s1-c9' as ChatId, 'Hi', 'composer')).toThrow('That chat is closed or no longer exists.')
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('counts a profile change only when the chat switched profiles', async () => {
    const { handlers, deps, chat } = handlersWith()
    await handlers.configure(A, { model: 'sonnet' })
    expect(deps.track).not.toHaveBeenCalled()
    vi.mocked(chat(A).configure).mockReturnValueOnce(true)
    await handlers.configure(A, { profile: 'builtin:general' })
    expect(deps.track).toHaveBeenCalledWith('chat_profile_changed', { profile: 'builtin:general' })
  })

  it("opens a chat through its session, counting only a new one, and gives back the chat's meta", async () => {
    const { handlers, deps, owner, chat } = handlersWith()
    const options = { model: 'opus', profile: 'mine' } as NewChatOptions
    expect(await handlers.create('s1', options)).toEqual({ meta: { id: B }, created: true })
    expect(deps.track).toHaveBeenCalledWith('chat_created', { agent: 'claude', model: 'opus', profile: 'custom' })
    owner.newChat.mockReturnValueOnce({ chat: chat(A), created: false })
    await handlers.create('s1', options)
    expect(deps.track).toHaveBeenCalledTimes(1)
  })

  it('closes, activates, reopens and deletes through the chat\'s session', async () => {
    const { handlers, owner, chat } = handlersWith()
    await handlers.close(A, undefined as unknown as boolean)
    expect(owner.closeChat).toHaveBeenCalledWith(chat(A), false)
    await handlers.activate(B)
    expect(owner.activateChat).toHaveBeenCalledWith(chat(B))
    await handlers.reopen('s1-c9' as ChatId)
    expect(owner.reopenChat).toHaveBeenCalledWith('s1-c9')
    await handlers.delete('s1-c9' as ChatId)
    expect(owner.deleteChat).toHaveBeenCalledWith('s1-c9')
  })

  it("gives an open chat's state, null for a closed one, and refuses other calls on a closed chat", async () => {
    const { handlers } = handlersWith()
    expect(await handlers.get(A)).toEqual({ items: [] })
    expect(await handlers.get('s1-c9' as ChatId)).toBeNull()
    expect(() => handlers.interrupt('s1-c9' as ChatId)).toThrow('That chat is closed or no longer exists.')
  })

  it("reaches the chat's queue and background work directly", async () => {
    const { handlers, chat } = handlersWith()
    await handlers.sendQueuedNow(A, 'q1')
    await handlers.editQueued(A, 'q1', [{ text: 'edited' }])
    await handlers.stopSubagent(A, 'tool-1')
    expect(chat(A).sendQueuedNow).toHaveBeenCalledWith('q1')
    expect(chat(A).editQueued).toHaveBeenCalledWith('q1', [{ text: 'edited' }])
    expect(chat(A).stopSubagent).toHaveBeenCalledWith('tool-1')
  })
})
