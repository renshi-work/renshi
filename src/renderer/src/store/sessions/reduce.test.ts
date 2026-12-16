import { describe, expect, it } from 'vitest'
import { missingChats, NO_SESSIONS, reduce, withChatState, type ChatData, type ChatId, type SessionData, type SessionMeta, type SessionsState, type StoreEvent } from './reduce'

type Payload<T extends StoreEvent['type'], K extends string> = Extract<StoreEvent, { type: T }> extends infer E ? (K extends keyof E ? E[K] : never) : never

const A = 'a-1' as ChatId
const B = 'a-2' as ChatId
const C = 'a-3' as ChatId

function chatMeta(id: ChatId, slot: number, closedAt?: number) {
  return { id, slot, name: `Chat ${slot}`, status: 'idle', closedAt }
}

function meta(id: string, chats = [chatMeta(A, 1), chatMeta(B, 2)], title = 'Session'): SessionMeta {
  return { id, title, project: '/p', cwd: '/p', chats, activeChat: chats[0]?.id } as unknown as SessionMeta
}

function chat(items: string[] = []): ChatData {
  return {
    items: items.map((id) => ({ id, kind: 'assistant', text: id })) as unknown as ChatData['items'],
    permissions: [],
    attached: [],
    queue: [],
    queuePaused: false,
    background: []
  }
}

function session(id = 's1'): SessionData {
  return {
    meta: meta(id),
    findings: [],
    artifacts: [],
    agentArtifacts: [],
    comments: [],
    fileComments: [],
    chats: { [A]: chat(['i1']), [B]: chat() },
    browsers: {}
  }
}

function opened(id = 's1'): SessionsState {
  const open = session(id)
  return { list: [meta('s0'), open.meta], open }
}

const item = (id: string, text = id) => ({ id, kind: 'assistant', text }) as unknown as Payload<'chats:item', 'item'>

describe('reduce', () => {
  it('adds a new session to the top of the list and replaces a known one', () => {
    const added = reduce(NO_SESSIONS, { type: 'sessions:meta', meta: meta('s1') })
    expect(added.list.map((s) => s.id)).toEqual(['s1'])
    const both = reduce(added, { type: 'sessions:meta', meta: meta('s2') })
    expect(both.list.map((s) => s.id)).toEqual(['s2', 's1'])
    const renamed = reduce(both, { type: 'sessions:meta', meta: meta('s1', undefined, 'Renamed') })
    expect(renamed.list.map((s) => s.title)).toEqual(['Session', 'Renamed'])
    expect(renamed.list[0]).toBe(both.list[0])
  })

  it("a chat's whole state replaces the one shown (a first message that came back)", () => {
    const state = opened()
    const next = reduce(state, { type: 'chats:state', sessionId: 's1', chatId: A, state: { ...chat(), attached: ['up'] } })
    expect(next.open?.chats[A]).toMatchObject({ items: [], attached: ['up'] })
    expect(next.open?.chats[B]).toBe(state.open?.chats[B])
  })

  it('a draft updates the session on screen but is listed only once created', () => {
    const state = { list: [meta('s0')], open: session() }
    const draft = { ...meta('s1', undefined, 'New session'), draft: { separate: true, git: true } }
    const during = reduce(state, { type: 'sessions:meta', meta: draft })
    expect(during.list).toBe(state.list)
    expect(during.open?.meta).toBe(draft)
    const created = reduce(during, { type: 'sessions:meta', meta: meta('s1') })
    expect(created.list.map((s) => s.id)).toEqual(['s1', 's0'])
  })

  it("updates the open session's meta and drops the state of chats no longer open, keeping the others' objects", () => {
    const state = opened()
    const next = reduce(state, { type: 'sessions:meta', meta: meta('s1', [chatMeta(A, 1), chatMeta(B, 2, 5)]) })
    expect(next.open!.meta).not.toBe(state.open!.meta)
    expect(Object.keys(next.open!.chats)).toEqual([A])
    expect(next.open!.chats[A]).toBe(state.open!.chats[A])
    expect(next.open!.artifacts).toBe(state.open!.artifacts)
  })

  it("leaves the open session alone on another session's meta", () => {
    const state = opened()
    const next = reduce(state, { type: 'sessions:meta', meta: meta('s9') })
    expect(next.open).toBe(state.open)
    expect(next.list[0].id).toBe('s9')
  })

  it('removes a deleted session from the list, and leaves the open one to App', () => {
    const state = opened()
    const next = reduce(state, { type: 'sessions:deleted', sessionId: 's1' })
    expect(next.list.map((s) => s.id)).toEqual(['s0'])
    expect(next.open).toBe(state.open)
  })

  it('ignores events of sessions not on screen, and every event while none is', () => {
    const state = opened()
    const event: StoreEvent = { type: 'chats:item', sessionId: 's2', chatId: A, item: item('x') }
    expect(reduce(state, event)).toBe(state)
    const closed = { ...state, open: null }
    expect(reduce(closed, { ...event, sessionId: 's1' })).toBe(closed)
  })

  it('ignores events that are not about sessions', () => {
    const state = opened()
    expect(reduce(state, { type: 'browsers:history' })).toBe(state)
    expect(reduce(state, { type: 'apps:changed' } as unknown as StoreEvent)).toBe(state)
    expect(reduce(state, { type: 'agentArtifacts:show', sessionId: 's1', artifactId: 'x' })).toBe(state)
    // Other features' contract events come through the same raw stream, some with the session's id.
    expect(reduce(state, { type: 'downloads:changed', sessionId: 's1' } as unknown as StoreEvent)).toBe(state)
    expect(reduce(state, { type: 'settings:changed', settings: {} } as unknown as StoreEvent)).toBe(state)
  })

  it('appends a new transcript item and replaces one with the same id; the other chat keeps its object', () => {
    const state = opened()
    const appended = reduce(state, { type: 'chats:item', sessionId: 's1', chatId: A, item: item('i2') })
    expect(appended.open!.chats[A].items.map((i) => i.id)).toEqual(['i1', 'i2'])
    expect(appended.open!.chats[B]).toBe(state.open!.chats[B])
    expect(appended.list).toBe(state.list)
    const replaced = reduce(appended, { type: 'chats:item', sessionId: 's1', chatId: A, item: item('i1', 'edited') })
    expect(replaced.open!.chats[A].items.map((i) => (i as unknown as { text: string }).text)).toEqual(['edited', 'i2'])
  })

  it('drops per-chat events of chats whose state is not loaded', () => {
    const state = opened()
    expect(reduce(state, { type: 'chats:item', sessionId: 's1', chatId: C, item: item('x') })).toBe(state)
    expect(reduce(state, { type: 'chats:queue', sessionId: 's1', chatId: C, queue: [], paused: true })).toBe(state)
  })

  it('adds and resolves permission requests', () => {
    const request = { id: 'p1', tool: 'Bash' } as unknown as Payload<'chats:permission', 'request'>
    const asked = reduce(opened(), { type: 'chats:permission', sessionId: 's1', chatId: B, request })
    expect(asked.open!.chats[B].permissions).toEqual([request])
    const resolved = reduce(asked, { type: 'chats:permissionResolved', sessionId: 's1', chatId: B, requestId: 'p1' })
    expect(resolved.open!.chats[B].permissions).toEqual([])
  })

  it('sets the queue, its pause and background tasks', () => {
    const queue = [{ id: 'q1' }] as unknown as Payload<'chats:queue', 'queue'>
    const tasks = [{ id: 't1' }] as unknown as Payload<'chats:background', 'tasks'>
    const queued = reduce(opened(), { type: 'chats:queue', sessionId: 's1', chatId: A, queue, paused: true })
    expect(queued.open!.chats[A]).toMatchObject({ queue, queuePaused: true })
    const busy = reduce(queued, { type: 'chats:background', sessionId: 's1', chatId: A, tasks })
    expect(busy.open!.chats[A].background).toBe(tasks)
  })

  it('adds findings and browser states', () => {
    const finding = { id: 'f1' } as unknown as Payload<'findings:added', 'finding'>
    const found = reduce(opened(), { type: 'findings:added', sessionId: 's1', finding })
    expect(found.open!.findings).toEqual([finding])
    expect(reduce(found, { type: 'findings:added', sessionId: 's2', finding }).open).toBe(found.open)
    const browser = 'b1' as Payload<'browsers:state', 'browserId'>
    const state = { url: 'https://x' } as unknown as Payload<'browsers:state', 'state'>
    const shown = reduce(found, { type: 'browsers:state', sessionId: 's1', browserId: browser, state })
    expect(shown.open!.browsers[browser]).toBe(state)
    const gone = reduce(shown, { type: 'browsers:state', sessionId: 's1', browserId: browser, state: null })
    expect(gone.open!.browsers[browser]).toBeNull()
  })

  it("replaces the artifacts and each loaded chat's attachments, keeping those main did not send", () => {
    const state = opened()
    const artifacts = [{ id: 'x1' }] as unknown as Payload<'attachables:changed', 'artifacts'>
    const next = reduce(state, { type: 'attachables:changed', sessionId: 's1', artifacts, attached: { [A]: ['x1'], [C]: ['x2'] } })
    expect(next.open!.artifacts).toBe(artifacts)
    expect(next.open!.chats[A].attached).toEqual(['x1'])
    expect(next.open!.chats[B].attached).toBe(state.open!.chats[B].attached)
    expect(next.open!.chats[C]).toBeUndefined()
  })

  it('keeps the object of a chat whose attachments did not change, so its Chat does not re-render', () => {
    const state = opened()
    const artifacts = [{ id: 'x1' }] as unknown as Payload<'attachables:changed', 'artifacts'>
    const same = [...state.open!.chats[B].attached]
    const next = reduce(state, { type: 'attachables:changed', sessionId: 's1', artifacts, attached: { [A]: ['x1'], [B]: same } })
    expect(next.open!.chats[A]).not.toBe(state.open!.chats[A])
    expect(next.open!.chats[B]).toBe(state.open!.chats[B])
  })

  it("replaces the agent's artifacts and the comments", () => {
    const agentArtifacts = [{ id: 'd1' }] as unknown as Payload<'agentArtifacts:changed', 'agentArtifacts'>
    const comments = [{ id: 'c1' }] as unknown as Payload<'agentArtifacts:changed', 'comments'>
    const next = reduce(opened(), { type: 'agentArtifacts:changed', sessionId: 's1', agentArtifacts, comments })
    expect(next.open!.agentArtifacts).toBe(agentArtifacts)
    expect(next.open!.comments).toBe(comments)
  })

  it('replaces the comments on the project\'s files', () => {
    const comments = [{ id: 'c1' }] as unknown as Payload<'projectFiles:commentsChanged', 'comments'>
    const state = opened()
    const next = reduce(state, { type: 'projectFiles:commentsChanged', sessionId: 's1', comments })
    expect(next.open!.fileComments).toBe(comments)
    expect(next.open!.comments).toBe(state.open!.comments)
    expect(reduce(state, { type: 'projectFiles:commentsChanged', sessionId: 's2', comments })).toBe(state)
  })
})

describe('missingChats', () => {
  it('lists the open chats whose state is not loaded, in slot order', () => {
    const state = opened()
    expect(missingChats(state)).toEqual([])
    const open = { ...state.open!, meta: meta('s1', [chatMeta(C, 3), chatMeta(A, 1), chatMeta(B, 2, 4)]) }
    expect(missingChats({ ...state, open })).toEqual([C])
    expect(missingChats(NO_SESSIONS)).toEqual([])
  })
})

describe('withChatState', () => {
  it("adds a fetched chat's state while its session is on screen and the chat still missing", () => {
    const state = opened()
    const fetched = chat(['z'])
    const next = withChatState(state, 's1', C, fetched)
    expect(next.open!.chats[C]).toBe(fetched)
    expect(next.open!.chats[A]).toBe(state.open!.chats[A])
    expect(withChatState(state, 's2', C, fetched)).toBe(state)
    expect(withChatState(state, 's1', A, fetched)).toBe(state)
    expect(withChatState({ ...state, open: null }, 's1', C, fetched).open).toBeNull()
  })
})
