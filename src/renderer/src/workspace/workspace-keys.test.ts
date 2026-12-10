import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import { reduce, type ChatData, type ChatId, type SessionData, type SessionMeta, type SessionsState, type StoreEvent } from '@/store/sessions/reduce'
import { workspaceKeys } from './workspace-keys'

const A = 'a-1' as ChatId
const meta = { id: 's1', title: 'S', project: '/p', cwd: '/p', chats: [{ id: A, slot: 1, name: 'Chat 1' }], activeChat: A } as unknown as SessionMeta
const chat = (): ChatData => ({ items: [], permissions: [], attached: [], queue: [], queuePaused: false, background: [] })
const opened = (): SessionsState => {
  const open: SessionData = { meta, findings: [], artifacts: [], agentArtifacts: [], comments: [], chats: { [A]: chat() }, browsers: {} }
  return { list: [meta], open }
}
const add = (state: SessionsState, item: object) => reduce(state, { type: 'chats:item', sessionId: 's1', chatId: A, item } as unknown as StoreEvent)

describe('workspaceKeys: what the workspace reads from every transcript, as strings', () => {
  it('a streamed answer leaves every key equal, so the workspace does not render again', () => {
    const state = add(opened(), { id: 'e1', kind: 'tool', name: 'Edit', input: { file_path: '/p/a.ts' }, status: 'done', ts: 1 })
    const before = workspaceKeys(state.open!)
    const streamed = add(add(state, { id: 'x', kind: 'assistant', text: 'Hel', ts: 2 }), { id: 'x', kind: 'assistant', text: 'Hello', ts: 2 })
    expect(streamed.open!.chats).not.toBe(state.open!.chats)
    expect(workspaceKeys(streamed.open!)).toEqual(before)
  })

  it('a finished edit changes the files touched and the git status key; a user message the sent ids', () => {
    const state = opened()
    const before = workspaceKeys(state.open!)
    const edited = add(state, { id: 'e1', kind: 'tool', name: 'Edit', input: { file_path: '/p/src/a.ts' }, status: 'done', ts: 1 })
    expect(workspaceKeys(edited.open!).touched).toBe('src/a.ts')
    expect(workspaceKeys(edited.open!).status).not.toBe(before.status)
    const sent = add(edited, { id: 'u1', kind: 'user', text: 'see', artifacts: [{ id: 'cap-1' }], ts: 2 })
    expect(workspaceKeys(sent.open!).sent).toBe('cap-1')
  })

  it('the same transcripts give the same object (computed once per change, not per read)', () => {
    const state = opened()
    expect(workspaceKeys(state.open!)).toBe(workspaceKeys(state.open!))
  })
})
