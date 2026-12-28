import { describe, expect, it } from 'vitest'
import type { SessionRequest } from '@/lib/workspace'
import { createSessionChannel, draftTakes, requestTarget } from './session-channel'

const COMMIT: SessionRequest = { kind: 'commit' }
const TAB: SessionRequest = { kind: 'show-tab', tab: 'changes' }
const COMPOSE: SessionRequest = { kind: 'compose', text: 'hello' }

function recorder() {
  const got: SessionRequest[] = []
  return { got, handler: (request: SessionRequest) => void got.push(request) }
}

describe('session channel', () => {
  it('delivers synchronously to a mounted subscriber', () => {
    const channel = createSessionChannel()
    const workspace = recorder()
    channel.subscribe('s1', 'workspace', workspace.handler)
    channel.post('s1', COMMIT)
    expect(workspace.got).toEqual([COMMIT])
  })

  it('holds a request posted before the subscribe and delivers it once, in order', () => {
    const channel = createSessionChannel()
    channel.post('s1', COMMIT)
    channel.post('s1', TAB)
    const first = recorder()
    const off = channel.subscribe('s1', 'workspace', first.handler)
    expect(first.got).toEqual([COMMIT, TAB])
    off()
    const second = recorder()
    channel.subscribe('s1', 'workspace', second.handler)
    expect(second.got).toEqual([])
  })

  it('drops what was held when the session is left', () => {
    const channel = createSessionChannel()
    channel.post('s1', COMMIT)
    channel.post('s1', COMPOSE)
    channel.leave('s1')
    const workspace = recorder()
    const chatPane = recorder()
    channel.subscribe('s1', 'workspace', workspace.handler)
    channel.subscribe('s1', 'chat-pane', chatPane.handler)
    expect(workspace.got).toEqual([])
    expect(chatPane.got).toEqual([])
  })

  it('delivers each request to its target only', () => {
    const channel = createSessionChannel()
    const workspace = recorder()
    const chatPane = recorder()
    channel.subscribe('s1', 'workspace', workspace.handler)
    channel.post('s1', COMPOSE)
    channel.post('s1', TAB)
    expect(workspace.got).toEqual([TAB])
    // The chat pane was not mounted: its request waits for it.
    channel.subscribe('s1', 'chat-pane', chatPane.handler)
    expect(chatPane.got).toEqual([COMPOSE])
  })

  it('keeps sessions apart', () => {
    const channel = createSessionChannel()
    const one = recorder()
    channel.subscribe('s1', 'workspace', one.handler)
    channel.post('s2', COMMIT)
    expect(one.got).toEqual([])
    channel.leave('s1')
    const two = recorder()
    channel.subscribe('s2', 'workspace', two.handler)
    expect(two.got).toEqual([COMMIT])
  })

  it('stops delivering once unsubscribed, and holds again', () => {
    const channel = createSessionChannel()
    const first = recorder()
    const off = channel.subscribe('s1', 'workspace', first.handler)
    off()
    channel.post('s1', COMMIT)
    expect(first.got).toEqual([])
    const second = recorder()
    channel.subscribe('s1', 'workspace', second.handler)
    expect(second.got).toEqual([COMMIT])
  })

  it('sends compose and chat commands to the chat pane, everything else to the workspace', () => {
    expect(requestTarget(COMPOSE)).toBe('chat-pane')
    expect(requestTarget({ kind: 'chat', command: { type: 'close-chat' } })).toBe('chat-pane')
    expect(requestTarget({ kind: 'show-chat', chatId: 'c2' as never })).toBe('chat-pane')
    expect(requestTarget({ kind: 'command', command: { type: 'toggle-terminal' } })).toBe('workspace')
    expect(requestTarget(COMMIT)).toBe('workspace')
  })
})

describe('the new session page (a draft)', () => {
  const FILES: SessionRequest = { kind: 'show-tab', tab: 'files' }
  const opens: SessionRequest[] = [
    { kind: 'open-view', value: 'app:linear:issues' },
    { kind: 'open-site-view', id: 'tidemail' },
    { kind: 'command', command: { type: 'show-browser' } }
  ]
  const files: SessionRequest[] = [FILES, { kind: 'command', command: { type: 'show-workspace-tab', tab: 'files' } }]
  const later: SessionRequest[] = [
    TAB,
    COMMIT,
    COMPOSE,
    { kind: 'open-terminal' },
    { kind: 'browser-tool', tool: 'screenshot' },
    { kind: 'command', command: { type: 'toggle-terminal' } },
    { kind: 'command', command: { type: 'show-workspace-tab', tab: 'notes' } },
    { kind: 'chat', command: { type: 'new-chat' } }
  ]

  it('takes what opens there: the views, a site view, a new browser, and Files in the project folder', () => {
    for (const request of [...opens, ...files]) expect(draftTakes(request, { separate: false })).toBe(true)
  })

  it('leaves Files for the first message while a separate copy is chosen, as every other request', () => {
    for (const request of opens) expect(draftTakes(request, { separate: true })).toBe(true)
    for (const request of files) expect(draftTakes(request, { separate: true })).toBe(false)
    for (const request of later) expect(draftTakes(request, { separate: false })).toBe(false)
  })
})
