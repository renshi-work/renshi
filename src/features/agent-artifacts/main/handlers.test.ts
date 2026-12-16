import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import { agentArtifactsHandlers } from './handlers'
import type { SessionAgentArtifacts } from './session-artifacts'

const CHAT = 'chat-1' as ChatId
const OTHER = 'chat-9' as ChatId

function setup() {
  const store = { entries: vi.fn(() => []), addMedia: vi.fn(async () => ({ src: 'a.png' })), threads: { reply: vi.fn() }, markSeen: vi.fn() }
  const mine = {
    store,
    attach: vi.fn(() => ({ id: 'r1' })),
    addComment: vi.fn(() => ({ comment: { id: 'c1' }, ref: { id: 'r1' } })),
    delete: vi.fn(),
    renameEntry: vi.fn(() => ({ file: 'cases/b.md', folder: false })),
    revealPath: vi.fn(() => '/p/.renshi/artifacts/plan.md')
  } as unknown as SessionAgentArtifacts
  const theirs = {} as SessionAgentArtifacts
  const deps = {
    artifacts: vi.fn(() => mine),
    chatArtifacts: vi.fn((chatId: ChatId) => (chatId === CHAT ? mine : theirs)),
    showInFolder: vi.fn(),
    openPath: vi.fn(async () => ''),
    fileManager: 'Finder',
    webGet: vi.fn(async () => null),
    captureTarget: vi.fn(() => 'on_screen' as const),
    track: vi.fn()
  }
  return { handlers: agentArtifactsHandlers(deps), deps, mine, store }
}

describe('agentArtifactsHandlers', () => {
  it("reaches the open session's artifacts, and the chat's session's for a chip", async () => {
    const { handlers, deps, mine, store } = setup()
    await handlers.entries('s1', 'a1')
    expect(deps.artifacts).toHaveBeenCalledWith('s1')
    expect(store.entries).toHaveBeenCalledWith('a1')
    expect(await handlers.attach(CHAT, 'a1', 'suite/a.spec.ts')).toBe('r1')
    expect(mine.attach).toHaveBeenCalledWith(CHAT, 'a1', 'suite/a.spec.ts')
  })

  it('adds media to a document, with the way to download it', async () => {
    const { handlers, deps, store } = setup()
    const media = { url: 'https://example.com/a.png' }
    expect(await handlers.addMedia('s1', 'a1', '', media)).toEqual({ src: 'a.png' })
    expect(store.addMedia).toHaveBeenCalledWith('a1', '', media, deps.webGet)
  })

  it('opens a document or data with the default app, never a program', async () => {
    const { handlers, deps, mine } = setup()
    await handlers.open('s1', 'a1', '')
    expect(deps.openPath).toHaveBeenCalledWith('/p/.renshi/artifacts/plan.md')
    vi.mocked(mine.revealPath).mockReturnValueOnce('/p/.renshi/artifacts/suite/run.sh')
    await expect(handlers.open('s1', 'a1', 'run.sh')).rejects.toThrow('Show it in Finder')
    expect(deps.openPath).toHaveBeenCalledTimes(1)
  })

  it('shows the artifact, or its file, in the file manager', async () => {
    const { handlers, deps, mine } = setup()
    await handlers.reveal('s1', 'a1', 'x.md')
    expect(mine.revealPath).toHaveBeenCalledWith('a1', 'x.md')
    expect(deps.showInFolder).toHaveBeenCalledWith('/p/.renshi/artifacts/plan.md')
  })

  it('adds a comment with its chip for a chat of the same session or a new one, and counts it', async () => {
    const { handlers, deps, mine } = setup()
    const input = { file: '', anchor: { type: 'file' as const }, body: 'x' }
    expect(await handlers.addComment('s1', CHAT, 'a1', input)).toEqual({ comment: { id: 'c1' }, ref: { id: 'r1' } })
    await handlers.addComment('s1', null, 'a1', input)
    expect(mine.addComment).toHaveBeenLastCalledWith(null, 'a1', input)
    expect(deps.track).toHaveBeenCalledTimes(2)
    expect(deps.track).toHaveBeenCalledWith('artifact_comment_added', { target: 'on_screen' })
    await expect(handlers.addComment('s1', OTHER, 'a1', input)).rejects.toThrow('That chat is in another session.')
    expect(deps.track).toHaveBeenCalledTimes(2)
  })

  it("renames inside a folder artifact through the session's slice, and counts it; a refusal is not counted", async () => {
    const { handlers, deps, mine } = setup()
    expect(await handlers.renameEntry('s1', 'a1', 'cases/a.md', 'b.md')).toEqual({ file: 'cases/b.md' })
    expect(deps.artifacts).toHaveBeenCalledWith('s1')
    expect(mine.renameEntry).toHaveBeenCalledWith('a1', 'cases/a.md', 'b.md')
    expect(deps.track).toHaveBeenCalledWith('artifact_entry_renamed', { folder: false })
    vi.mocked(mine.renameEntry).mockImplementationOnce(() => {
      throw new Error('The agent is writing in this folder.')
    })
    await expect(handlers.renameEntry('s1', 'a1', 'cases/b.md', 'c.md')).rejects.toThrow('The agent is writing in this folder.')
    expect(deps.track).toHaveBeenCalledTimes(1)
  })

  it("replies as the user (the agent's replies go through its tool)", async () => {
    const { handlers, store } = setup()
    await handlers.reply('s1', 'c1', 'Thanks')
    expect(store.threads.reply).toHaveBeenCalledWith('c1', 'Thanks', 'user')
  })
})
