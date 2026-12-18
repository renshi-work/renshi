import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { FileRef } from '../../features/project-files/shared'
import type { Attachable } from '../../shared/attachables'
import { FIXTURES } from '../../shared/attachables/test-fixtures'
import type { ToolImage } from '../../shared/core/agents'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import { FILES_FOLDER, LEGACY_FILES_FOLDER } from '../../shared/core/legacy-names'
import { MAX_OPEN_CHATS, SETTLE_AFTER_MS } from '../../shared/chats'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { Finding } from '../../features/findings/shared'
import type { SessionManager } from './manager'
import type { StoredSession } from './store'

/**
 * The session's own rules about its chats (sessions/CLAUDE.md § Sessions and chats): what the user hits when opening,
 * closing, reopening and deleting chat tabs, and what a session keeps or sweeps. Session is built for real with its
 * slices, over a temporary folder (its files) and a temporary userData (its store, notes); Electron, telemetry and
 * settings are mocked like mcp.test, and the manager is a small fake of what Session calls on it.
 */

const root = mkdtempSync(join(tmpdir(), 'renshi-session-'))
vi.mock('electron', () => ({
  app: { getPath: () => join(root, 'userData'), getAppPath: () => root, isPackaged: false, getVersion: () => '0' },
  session: { fromPartition: () => ({ on: () => {}, off: () => {} }) }
}))
vi.mock('../telemetry', () => ({ track: () => {}, reportError: () => {}, appLog: { error: () => {}, line: () => {} } }))
vi.mock('../settings/store', () => ({ getSettings: () => DEFAULT_SETTINGS }))
// The apps' modules start workers and read Electron at load; a session only calls them when an app is used.
vi.mock('../../features/notifications/main', () => ({}))
// Claude's title for a first message: never a real CLI call here.
const { titleFromMessage, forkConversation } = vi.hoisted(() => ({
  titleFromMessage: vi.fn<(text: string, options?: { provider: string }) => Promise<string | null>>(async () => null),
  forkConversation: vi.fn<() => Promise<string>>(async () => Promise.reject(new Error('No conversation in this test')))
}))
/** Claude Code's list as read: what these tests pick from. */
const { CATALOGS } = vi.hoisted(() => {
  const claude = (id: string, efforts: string[], auto: boolean, fast = false) => ({ id, label: id, efforts, fast, auto })
  const loading = { state: 'loading', models: [], complete: false, remembered: [] }
  const models = [
    claude('claude-opus-5-5', ['low', 'medium', 'high', 'xhigh', 'max'], true, true),
    claude('claude-opus-4-6', ['low', 'medium', 'high', 'max'], true),
    { ...claude('claude-haiku-4-5-20251001', [], false), aliases: ['claude-haiku-4-5'] }
  ]
  return { CATALOGS: { claude: { state: 'live', models, complete: false, remembered: [] }, codex: loading, copilot: loading, deepseek: loading } }
})
vi.mock('../../features/agents/main', async (importOriginal) => ({ ...(await importOriginal<object>()), titleFromMessage, forkConversation, agentCatalogs: () => CATALOGS }))

// The branch's rename after the first message: the test says when it lands and with what name.
const { renameBranch } = vi.hoisted(() => ({ renameBranch: vi.fn<() => Promise<string | null>>(async () => null) }))
vi.mock('../projects/worktrees', async (importOriginal) => ({ ...(await importOriginal<object>()), nameBranch: renameBranch }))

const { Session, sendFirstMessage } = await import('./session')
const { chatHost } = await import('./chat-host')
const { nodeGit } = await import('../../features/changes/main')
const { flushSessions } = await import('./store')
const { notesFiles } = await import('../../features/notes/main')
const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => DEFAULT_SETTINGS, folderArtifacts: () => [] } as unknown as Parameters<typeof configureApps>[0])

/** What Session calls on its manager: events are recorded by name, the rest does nothing. */
function fakeManager() {
  const events: string[] = []
  const emitters = new Proxy({}, { get: (_, area: string) => new Proxy({}, { get: (_, event: string) => () => events.push(`${area}.${event}`) }) })
  const calls: Pick<SessionManager, 'register' | 'unregister' | 'showChat' | 'notify' | 'list' | 'chatOnScreen' | 'agentActivity'> = {
    register: () => {},
    unregister: () => {},
    showChat: () => {},
    notify: () => {},
    list: () => [],
    chatOnScreen: () => false,
    agentActivity: () => {}
  }
  const manager = {
    ...calls,
    events: emitters,
    browsers: { views: {}, onScreen: () => false },
    tools: { urlsFor: () => ({ browser: '', report: '', settings: '', apps: '' }), closeChat: () => {} }
  } as unknown as SessionManager
  return { manager, events }
}

let sessionCount = 0
const opened: InstanceType<typeof Session>[] = []

const chatMeta = (sessionId: string, slot: number, extra: Partial<ChatMeta> = {}): ChatMeta => ({
  id: `${sessionId}-c${slot}` as ChatId,
  sessionId,
  name: `Chat ${slot}`,
  autoName: true,
  slot,
  provider: 'claude',
  permissionMode: 'ask',
  model: 'claude-opus-5-5',
  effort: 'medium',
  status: 'idle',
  profile: 'builtin:qa',
  createdAt: 0,
  lastActiveAt: 0,
  ...extra
})

/** A session in its own temporary folder with `chats` open (one by default), as the store would load it. */
function open(
  options: { chats?: number; artifacts?: Attachable[]; findings?: Finding[]; attached?: string[]; folder?: (cwd: string, id: string) => Pick<StoredSession, 'agentArtifacts' | 'comments'> } = {}
) {
  const id = `s${++sessionCount}`
  const cwd = mkdtempSync(join(root, 'cwd-'))
  const kept = options.folder?.(cwd, id)
  const chats = Array.from({ length: options.chats ?? 1 }, (_, i) => chatMeta(id, i + 1))
  const meta: SessionMeta = {
    id,
    title: 'New session',
    project: cwd,
    cwd,
    files: 'session',
    environment: { id: 'default', name: 'Default' },
    createdAt: 0,
    updatedAt: 0,
    chats,
    activeChat: chats[0].id
  }
  const data: StoredSession = {
    meta,
    findings: options.findings ?? [],
    artifacts: options.artifacts ?? [],
    agentArtifacts: kept?.agentArtifacts ?? [],
    comments: kept?.comments ?? [],
    fileComments: [],
    chats: Object.fromEntries(chats.map((c, i) => [c.id, { items: [], attached: i === 0 ? [...(options.attached ?? [])] : [] }]))
  }
  const fake = fakeManager()
  const session = new Session(data, fake.manager)
  opened.push(session)
  return { session, data, meta, ...fake }
}

/** Something said in a chat, so closing it keeps it under Closed chats. */
const say = (session: InstanceType<typeof Session>, chatId: ChatId) =>
  session.data.chats[chatId].items.push({ id: `m-${chatId}`, kind: 'user', text: 'Hello', ts: 0 })

afterEach(() => {
  for (const session of opened.splice(0)) session.dispose()
})
afterAll(() => {
  flushSessions()
  rmSync(root, { recursive: true, force: true })
})

describe('a new chat\'s first message', () => {
  it('goes out with who sent it and with what, and not at all when there is none', async () => {
    const send = vi.fn(async () => {})
    await sendFirstMessage({ send }, { prompt: ' Check the login ' }, { by: 'user', via: 'setup_project_button' })
    await sendFirstMessage({ send }, { prompt: '  ' }, { by: 'user' })
    await sendFirstMessage({ send }, { prompt: 'Daily triage' }, { by: 'routine', via: 'none' })
    expect(send.mock.calls).toEqual([
      [[{ text: 'Check the login' }], { by: 'user', via: 'setup_project_button' }],
      [[{ text: 'Daily triage' }], { by: 'routine', via: 'none' }]
    ])
  })
})

describe('a message that starts the session (`starts_session`)', () => {
  it('is the first said in any of its chats, open or closed; a chat closed with only a draft does not count', async () => {
    const { session, meta, manager } = open({ chats: 3 })
    const [first, second, third] = meta.chats
    const others = () => chatHost(session, manager, first).session.othersStarted()
    expect(await session.closeChat(session.chats.get(third.id)!, true)).toEqual({ deleted: false })
    expect(others()).toBe(false)
    say(session, second.id)
    expect(others()).toBe(true)
    await session.closeChat(session.chats.get(second.id)!, false)
    expect(others()).toBe(true)
  })
})

describe('opening chats', () => {
  it(`refuses a chat past ${MAX_OPEN_CHATS} open ones`, () => {
    const { session } = open({ chats: MAX_OPEN_CHATS })
    expect(() => session.createChat({})).toThrow('Close a chat to open another.')
    expect(session.chats.size).toBe(MAX_OPEN_CHATS)
  })

  it('a new chat takes the next free slot and becomes the active one', () => {
    const { session, meta } = open({ chats: 2 })
    const chat = session.createChat({})
    expect(chat.meta.slot).toBe(3)
    expect(meta.activeChat).toBe(chat.id)
  })

  it('starts in Auto by default: Claude Code runs it, Codex runs in its sandbox', () => {
    const { session } = open({ chats: 1 })
    expect(session.createChat({ provider: 'claude' }).meta.permissionMode).toBe('auto')
    expect(session.createChat({ provider: 'codex' }).meta).toMatchObject({ permissionMode: 'ask', chosenPermission: 'auto' })
  })

  it('fits the options asked to the model', () => {
    const { session } = open({ chats: 1 })
    expect(session.createChat({ provider: 'claude', model: 'claude-opus-4-6', effort: 'xhigh', fast: true }).meta).toMatchObject({ model: 'claude-opus-4-6', effort: 'high', fast: undefined })
    // No Auto on this one.
    expect(session.createChat({ provider: 'claude', model: 'claude-haiku-4-5' }).meta).toMatchObject({ permissionMode: 'acceptEdits', chosenPermission: 'auto' })
  })
})

const conversation = (session: InstanceType<typeof Session>, chatId: ChatId) =>
  session.data.chats[chatId].items.push(
    { id: 'u1', kind: 'user', text: 'Check the login page', ts: 1 },
    { id: 'a1', kind: 'assistant', text: 'Two of three pass.', ts: 2 },
    { id: 'e1', kind: 'turn-end', ts: 3, agentRef: 'uuid-1' },
    { id: 'u2', kind: 'user', text: 'Now Firefox', ts: 4 },
    { id: 'e2', kind: 'turn-end', ts: 5, stopped: true }
  )

describe('branching a chat', () => {
  it('New chat from here: a new active tab with the conversation up to the turn, the same agent, and the hand-over', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    source.meta.name = 'Login checks'
    source.meta.provider = 'codex'
    source.meta.model = 'gpt-5.5'
    source.meta.permissionMode = 'bypass'
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'e1', 'after')
    expect(chat.items.map((i) => i.id)).toEqual(['u1', 'a1', 'e1'])
    // The copied refs belong to the source's conversation.
    expect(chat.items[2]).not.toHaveProperty('agentRef')
    expect(source.items[2]).toMatchObject({ agentRef: 'uuid-1' })
    expect(chat.meta).toMatchObject({ name: 'Login checks 2', autoName: false, provider: 'codex', model: 'gpt-5.5', permissionMode: 'bypass', slot: 2 })
    expect(chat.meta.branch).toEqual({ from: source.id, fromName: 'Login checks', items: 3, note: { kind: 'handover', file: 'chat-2-earlier.md' } })
    expect(readFileSync(join(meta.cwd, '.context', 'sessions', meta.id, 'chat-2-earlier.md'), 'utf8')).toContain('Two of three pass.')
    expect(meta.activeChat).toBe(chat.id)
  })

  it('keeps the permission mode chosen and Fast off, so a branch moved to Claude Code runs Auto too', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    Object.assign(source.meta, { provider: 'codex', model: 'gpt-6-sol', permissionMode: 'ask', chosenPermission: 'auto' })
    conversation(session, source.id)
    // Fast is the agent's default, but this chat has it off.
    const fast = DEFAULT_SETTINGS.agents.codex.fast
    DEFAULT_SETTINGS.agents.codex.fast = true
    const chat = await session.branchChat(source, 'e1', 'after').finally(() => (DEFAULT_SETTINGS.agents.codex.fast = fast))
    expect(chat.meta).toMatchObject({ permissionMode: 'ask', chosenPermission: 'auto', fast: undefined })
    chat.configure({ provider: 'claude' })
    expect(chat.meta).toMatchObject({ permissionMode: 'auto', chosenPermission: undefined })
  })

  it('a copy of the conversation knows what its source started with: what that one was told since is told again', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    source.meta.providerSessionId = 'one'
    const start = { sections: [{ id: 'instructions' as const, text: 'Be brief.', facts: { text: 'Be brief.' } }] }
    const known = { sections: [{ id: 'instructions' as const, text: 'Be thorough.', facts: { text: 'Be thorough.' } }] }
    source.data.knowledge = { known, start, told: ['instructions'] }
    forkConversation.mockResolvedValueOnce('two')
    const chat = await session.branchChat(source, 'e1', 'after')
    expect(chat.meta).toMatchObject({ providerSessionId: 'two', branch: { note: { kind: 'exact' } } })
    expect(chat.data.knowledge).toEqual({ known: start, unsure: ['instructions'] })
    expect(chat.context().pending).toContainEqual({ label: 'Project instructions', detail: 'removed' })

    source.data.knowledge = { known }
    forkConversation.mockResolvedValueOnce('three')
    expect((await session.branchChat(source, 'e1', 'after')).data.knowledge).toEqual({ known })
    // Its start is unknown (a chat from before): the branch is told everything.
    source.data.knowledge = { known, start: null }
    forkConversation.mockResolvedValueOnce('four')
    const unknown = await session.branchChat(source, 'e1', 'after')
    expect(unknown.data.knowledge).toBeUndefined()
    expect(unknown.context()).toMatchObject({ started: true, pending: [{ label: 'Instructions' }] })
    // A hand-over starts a new conversation, with the briefing.
    expect((await session.branchChat(source, 'u2', 'before')).data.knowledge).toBeUndefined()
  })

  it('Edit: the conversation before the message, without it', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'u2', 'before')
    expect(chat.items.map((i) => i.id)).toEqual(['u1', 'a1', 'e1'])
  })

  it('Edit on the first message: a fresh chat, nothing to hand over', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'u1', 'before')
    expect(chat.items).toEqual([])
    // Still a branch (closing it unsent deletes it), with nothing copied and nothing to tell the agent.
    expect(chat.meta.branch).toEqual({ from: source.id, fromName: source.meta.name, items: 0 })
  })

  it('+ never reuses an Edit on the first message: it makes a new chat', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const branch = await session.branchChat(source, 'u1', 'before')
    const { chat, created } = session.newChat({})
    expect(created).toBe(true)
    expect(chat.id).not.toBe(branch.id)
  })

  it(`is refused at ${MAX_OPEN_CHATS} open chats`, async () => {
    const { session, meta } = open({ chats: MAX_OPEN_CHATS })
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    await expect(session.branchChat(source, 'e1', 'after')).rejects.toThrow('Close a chat to open another.')
  })
})

describe('closing chats', () => {
  it('refuses to close the last open chat', async () => {
    const { session, meta } = open()
    say(session, meta.chats[0].id)
    await expect(session.closeChat(session.active, false)).rejects.toThrow('The last chat of a session cannot be closed')
  })

  it('refuses to close a chat whose agent is running', async () => {
    const { session, meta } = open({ chats: 2 })
    const running = session.chats.get(meta.chats[1].id)!
    running.meta.status = 'running'
    await expect(session.closeChat(running, false)).rejects.toThrow('Stop the agent before closing this chat.')
    expect(session.chats.has(running.id)).toBe(true)
  })

  it('keeps a chat something was said in, under Closed chats', async () => {
    const { session, meta } = open({ chats: 2 })
    const second = meta.chats[1]
    say(session, second.id)
    expect(await session.closeChat(session.chats.get(second.id)!, false)).toEqual({ deleted: false })
    expect(second.closedAt).toBeTypeOf('number')
    expect(meta.chats).toContain(second)
  })

  it('deletes an empty chat instead, freeing its slot', async () => {
    const { session, meta } = open({ chats: 2 })
    const second = meta.chats[1]
    expect(await session.closeChat(session.chats.get(second.id)!, false)).toEqual({ deleted: true })
    expect(meta.chats.map((c) => c.id)).not.toContain(second.id)
    expect(session.createChat({}).meta.slot).toBe(2)
  })

  it('keeps an empty chat with a draft in its composer', async () => {
    const { session, meta } = open({ chats: 2 })
    expect(await session.closeChat(session.chats.get(meta.chats[1].id)!, true)).toEqual({ deleted: false })
  })

  it('deletes an Edit closed unsent, its draft and hand-over with it, freeing its slot', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'u2', 'before')
    const handover = join(meta.cwd, '.context', 'sessions', meta.id, 'chat-2-earlier.md')
    expect(existsSync(handover)).toBe(true)
    expect(await session.closeChat(chat, true)).toEqual({ deleted: true })
    expect(meta.chats.map((c) => c.id)).not.toContain(chat.id)
    expect(existsSync(handover)).toBe(false)
    expect(session.createChat({}).meta.slot).toBe(2)
  })

  it('deletes a "New chat from here" closed unsent', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'e1', 'after')
    expect(await session.closeChat(chat, false)).toEqual({ deleted: true })
    expect(meta.chats.map((c) => c.id)).not.toContain(chat.id)
  })

  it('deletes an Edit on the first message closed with its draft', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'u1', 'before')
    expect(await session.closeChat(chat, true)).toEqual({ deleted: true })
  })

  it('keeps a branch a message was sent in, under Closed chats', async () => {
    const { session, meta } = open()
    const source = session.chats.get(meta.chats[0].id)!
    conversation(session, source.id)
    const chat = await session.branchChat(source, 'u2', 'before')
    chat.data.items.push({ id: 'u3', kind: 'user', text: 'Now Safari', ts: 6 })
    expect(await session.closeChat(chat, false)).toEqual({ deleted: false })
    expect(chat.meta.closedAt).toBeTypeOf('number')
    expect(meta.chats).toContain(chat.meta)
  })
})

describe('reopening chats', () => {
  it('counts against the cap', async () => {
    const { session, meta } = open({ chats: MAX_OPEN_CHATS })
    const last = meta.chats[MAX_OPEN_CHATS - 1]
    say(session, last.id)
    await session.closeChat(session.chats.get(last.id)!, false)
    session.createChat({})
    expect(() => session.reopenChat(last.id)).toThrow('Close a chat to open another.')
    expect(last.closedAt).toBeTypeOf('number')
  })

  it('opens a closed chat again with its conversation, as the active chat', async () => {
    const { session, meta } = open({ chats: 2 })
    const second = meta.chats[1]
    say(session, second.id)
    await session.closeChat(session.chats.get(second.id)!, false)
    const chat = session.reopenChat(second.id)
    expect(chat.items.map((i) => i.id)).toEqual([`m-${second.id}`])
    expect(second.closedAt).toBeUndefined()
    expect(meta.activeChat).toBe(second.id)
  })
})

describe('deleting a chat', () => {
  it('keeps the findings its agent recorded', async () => {
    const id = `s${sessionCount + 1}`
    const finding: Finding = { id: 'f1', type: 'bug', title: 'Cart total is wrong', severity: 'high', ts: 0, chatId: `${id}-c2` as ChatId }
    const { session, data, meta } = open({ chats: 2, findings: [finding] })
    await session.deleteChat(meta.chats[1].id)
    expect(meta.chats).toHaveLength(1)
    expect(data.findings).toEqual([finding])
  })

  it('removes the images its tools returned, less the ones another chat shows: a branch, a closed chat', async () => {
    const { session, meta } = open({ chats: 2 })
    const png = (width: number) => {
      const data = Buffer.alloc(33)
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(data)
      data.writeUInt32BE(width, 16)
      data.writeUInt32BE(1, 20)
      return data.toString('base64')
    }
    const [shared, later, closedOne] = session.toolImages.keep([png(1), png(2), png(3)])
    const shot = (id: string, image: ToolImage) => ({ id, kind: 'tool' as const, name: 'mcp__shots__take', input: {}, status: 'done' as const, images: [image], ts: 1 })
    const source = session.chats.get(meta.chats[0].id)!
    const closed = meta.chats[1].id
    session.data.chats[source.id].items.push(
      { id: 'u1', kind: 'user', text: 'Screens', ts: 1 },
      shot('t1', shared),
      { id: 'e1', kind: 'turn-end', ts: 2 },
      { id: 'u2', kind: 'user', text: 'More', ts: 3 },
      shot('t2', later),
      { id: 'e2', kind: 'turn-end', ts: 4 }
    )
    session.data.chats[closed].items.push({ id: 'u3', kind: 'user', text: 'Screens', ts: 1 }, shot('t3', closedOne))
    const branch = await session.branchChat(source, 'e1', 'after')
    expect(branch.items.find((i) => i.id === 't1')).toMatchObject({ images: [shared] })
    await session.closeChat(session.chats.get(closed)!, false)

    const files = () => readdirSync(join(root, 'userData', 'sessions', meta.id, 'tool-images')).sort()
    const named = (...images: ToolImage[]) => images.map((image) => ('file' in image ? image.file : '')).sort()
    expect(files()).toEqual(named(shared, later, closedOne))
    await session.deleteChat(source.id)
    expect(files()).toEqual(named(shared, closedOne))
    await session.deleteChat(closed)
    expect(files()).toEqual(named(shared))
  })
})

describe('a blank session', () => {
  it('is blank until its notes hold some text', () => {
    const { session, meta } = open()
    expect(session.blank()).toBe(true)
    notesFiles.save(meta.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Try the coupon' }] }] })
    expect(session.blank()).toBe(false)
  })
})

describe('the commands run for a session', () => {
  it('work in its folder with its variables, and stop when it goes', async () => {
    const { session, meta } = open()
    expect(session.jobs.variables()).toContainEqual({ name: 'RENSHI_ENVIRONMENT', set: true })
    const log = join(meta.cwd, 'job.log')
    const job = await session.jobs.start(
      { command: 'node', args: ['-e', 'console.log(process.env.RENSHI_ENVIRONMENT, process.cwd()); setInterval(() => {}, 1000)'], log },
      'allowed'
    )
    await vi.waitFor(() => expect(readFileSync(log, 'utf8')).toBe(`Default ${realpathSync(meta.cwd)}\n`), { timeout: 5000 })
    session.dispose()
    expect(await job.done).toMatchObject({ stopped: true })
    expect(() => session.jobs.variables('another')).toThrow('That environment no longer exists.')
  })
})

describe('loading', () => {
  it('sweeps an upload taken off a message and never sent, and keeps one still attached', () => {
    const upload = (id: string) => ({ ...FIXTURES.find((f) => f.id === 'up-text')!, id, dir: join(root, 'uploads', id) }) as Attachable
    const { session } = open({ artifacts: [upload('detached'), upload('attached')], attached: ['attached'] })
    expect(session.attachables.list.map((a) => a.id)).toEqual(['attached'])
  })
})

describe('a files folder left under the old name', () => {
  // A link, files committed in it or a failed rename kept `<cwd>/<old>` in place (legacy-files-folder.ts).
  it('is the files folder its artifacts are read from: records and comments kept, no empty new folder made', () => {
    const { session, meta, data } = open({
      folder: (cwd, id) => {
        const artifacts = join(cwd, LEGACY_FILES_FOLDER, 'sessions', id, 'artifacts')
        mkdirSync(artifacts, { recursive: true })
        writeFileSync(join(artifacts, 'plan.md'), '# Plan\n')
        return {
          agentArtifacts: [{ id: 'a1', path: 'plan.md', type: 'document', title: 'Plan', createdAt: 0, updatedAt: 0, updatedBy: 'agent' }],
          comments: [{ id: 'k1', artifactId: 'a1', file: '', anchor: { type: 'file' }, body: 'Add the refund case', createdAt: 0, status: 'open', replies: [] }]
        }
      }
    })
    session.agentArtifacts.store.start()
    expect(meta.legacyFiles).toBe(true)
    expect(session.filesDir).toBe(join(meta.cwd, LEGACY_FILES_FOLDER, 'sessions', meta.id))
    expect(existsSync(join(meta.cwd, FILES_FOLDER))).toBe(false)
    expect(data.agentArtifacts.map((a) => a.id)).toEqual(['a1'])
    expect(data.comments.map((c) => c.id)).toEqual(['k1'])
  })
})

describe('a comment on a project file', () => {
  const comment = (session: InstanceType<typeof Session>, chatId: ChatId, body: string) => session.projectFiles.addComment(chatId, 'a.ts', { anchor: { type: 'file' }, body })
  /** What `Chat.deliver` does with a message's attachables. */
  const send = (session: InstanceType<typeof Session>, chatId: ChatId) => {
    const message = session.attachables.attached(chatId).splice(0).map((id) => session.attachables.find(id)!)
    session.beforeSend(chatId, message)
    session.data.chats[chatId].items.push({ id: `m-${message[0]?.id}`, kind: 'user', text: '', ts: 0, artifacts: message })
    session.attachables.markSent(message)
    session.attachables.sweepDetached()
    return message as FileRef[]
  }

  it('is the session\'s: it outlives the chat it went to, and the one whose message box held it', async () => {
    const { session, data, meta, events } = open({ chats: 3 })
    const [one, two, three] = meta.chats.map((c) => c.id)
    writeFileSync(join(meta.cwd, 'a.ts'), 'one\n')
    comment(session, one, 'first')
    expect(events).toContain('projectFiles.commentsChanged')
    expect(session.state().fileComments).toHaveLength(1)
    expect(send(session, one)[0].comments!.map((c) => c.body)).toEqual(['first'])
    await session.deleteChat(one)
    expect(session.attachables.list).toMatchObject([{ kind: 'file-ref', sent: true }])
    const { ref } = comment(session, two, 'second')
    await session.deleteChat(two)
    // Its unsent chip went with the chat; the comment waits for the next message that carries the file.
    expect(session.attachables.find(ref.id)).toBeUndefined()
    expect(data.fileComments.map((c) => [c.body, c.status])).toEqual([['first', 'sent'], ['second', 'open']])
    session.projectFiles.attach(three, join(meta.cwd, 'a.ts'))
    expect(send(session, three)[0].comments!.map((c) => c.body)).toEqual(['second'])
  })

  it('keeps waiting when its chip is taken off unsent, and keeps the session from being blank', () => {
    const { session, data, meta } = open()
    const chatId = meta.chats[0].id
    writeFileSync(join(meta.cwd, 'a.ts'), 'one\n')
    const { ref } = comment(session, chatId, 'first')
    session.attachables.attach(chatId, ref.id, false)
    session.attachables.sweepDetached()
    expect(session.attachables.list).toEqual([])
    expect(data.fileComments).toMatchObject([{ status: 'open' }])
    expect(session.blank()).toBe(false)
  })

  it('a branch of the chat keeps the message as it went; the thread stays one, the session\'s', async () => {
    const { session, data, meta } = open()
    const chatId = meta.chats[0].id
    writeFileSync(join(meta.cwd, 'a.ts'), 'one\n')
    const added = comment(session, chatId, 'first').comment
    send(session, chatId)
    const branch = await session.branchChat(session.chats.get(chatId)!, data.chats[chatId].items[0].id, 'after')
    session.projectFiles.comments.reply(added.id, 'Done')
    const copied = data.chats[branch.id].items[0] as { artifacts?: FileRef[] }
    expect(copied.artifacts![0].comments).toMatchObject([{ id: added.id, replies: [] }])
    expect(data.fileComments).toMatchObject([{ id: added.id, replies: [{ author: 'agent' }] }])
  })
})

describe('the project files open in the window', () => {
  it('are watched until the session goes, a chat at work being the one that changes them', async () => {
    const { session, meta, events } = open({ chats: 2 })
    const file = join(meta.cwd, 'a.ts')
    const told = () => events.filter((name) => name === 'projectFiles.fileChanged').length
    writeFileSync(file, 'one\n')
    await session.projectFiles.watch([{ path: 'a.ts' }])
    meta.chats[1].status = 'running'
    writeFileSync(file, 'two\n')
    // The turn's end looks at once, through the slice's hook, and settles it.
    session.turnEnded(meta.chats[1].id)
    await vi.waitFor(() => expect(told()).toBe(1))
    session.dispose()
    writeFileSync(file, 'three\n')
    session.turnEnded(meta.chats[1].id)
    await new Promise((done) => setTimeout(done, 50))
    expect(told()).toBe(1)
  })
})

describe('briefings', () => {
  /** The slots of the chats whose Context tab is to read again while `change` runs. */
  const told = async (session: InstanceType<typeof Session>, change: () => unknown) => {
    const spies = [...session.chats.values()].map((chat) => ({ slot: chat.meta.slot, spy: vi.spyOn(chat, 'contextChanged') }))
    await change()
    return spies.filter(({ spy }) => spy.mock.calls.length).map(({ slot }) => slot)
  }

  it('a new chat is told to the other open ones', async () => {
    const { session } = open({ chats: 2 })
    expect(await told(session, () => session.createChat({}))).toEqual([1, 2])
  })

  it('a chat closed or renamed is told to the ones still open', async () => {
    const { session, meta } = open({ chats: 3 })
    say(session, meta.chats[2].id)
    expect(await told(session, () => session.closeChat(session.chats.get(meta.chats[2].id)!, false))).toEqual([1, 2])
    expect(await told(session, () => session.chats.get(meta.chats[0].id)!.rename('Cart'))).toEqual([1, 2])
  })

  it("a chat renamed goes with the other chat's next message", () => {
    const { session, meta } = open({ chats: 2 })
    const [first, second] = meta.chats.map((c) => session.chats.get(c.id)!)
    second.briefing()
    second.setProviderSessionId('one')
    second.briefingDelivered()
    expect(second.context()).toMatchObject({ started: true, pending: [] })
    first.rename('Cart')
    expect(second.context().pending).toEqual([{ label: 'Chat 1', detail: 'renamed to "Cart"' }])
    expect(readFileSync(join(meta.cwd, '.context', 'sessions', meta.id, 'chat-2.md'), 'utf8')).not.toContain('Cart')
  })

  it('a checkout in the project folder is told, once', async () => {
    const { session, meta } = open()
    mkdirSync(join(meta.cwd, '.git'))
    const head = (branch: string) => writeFileSync(join(meta.cwd, '.git', 'HEAD'), `ref: refs/heads/${branch}\n`)
    head('main')
    session.syncCheckedOut()
    head('develop')
    expect(await told(session, () => session.syncCheckedOut())).toEqual([1])
    vi.restoreAllMocks()
    expect(await told(session, () => session.syncCheckedOut())).toEqual([])
    expect(meta.worktree).toBeUndefined()
  })
})

describe('activity', () => {
  it('moves when a chat sends, stops or asks, and a message brings a settled session back', () => {
    const { session, meta } = open()
    session.setSettled(true)
    session.activity('stopped')
    expect(meta.settledAt).toBeDefined()
    session.activity('asked')
    expect(meta.settledAt).toBeDefined()
    const before = meta.activityAt!
    vi.spyOn(Date, 'now').mockReturnValueOnce(before + 5)
    session.activity('sent')
    expect(meta.activityAt).toBe(before + 5)
    expect(meta.settledAt).toBeUndefined()
  })

  it('does not move when a chat is shown', () => {
    const { session, meta } = open({ chats: 2 })
    meta.activityAt = 7
    const [first, second] = session.chats.values()
    session.activateChat(second)
    session.activateChat(first)
    expect(meta.activityAt).toBe(7)
  })
})

describe('settling', () => {
  it('settles and brings back without bumping the session, and nothing is removed', () => {
    const { session, meta, events } = open()
    session.setSettled(true)
    expect(meta.settledAt).toBeGreaterThan(0)
    expect(meta.updatedAt).toBe(0)
    expect(events).toContain('sessions.meta')
    session.setSettled(false)
    expect(meta.settledAt).toBeUndefined()
    expect(session.chats.size).toBe(1)
  })

  it('is refused while an agent works, the session needs the user or a queue holds messages', () => {
    const { session, meta } = open()
    meta.chats[0].status = 'running'
    expect(() => session.setSettled(true)).toThrow('Wait for the agent to finish before settling this session.')
    meta.chats[0].status = 'idle'
    meta.chats[0].waiting = true
    expect(() => session.setSettled(true)).toThrow()
    meta.chats[0].waiting = false
    meta.chats[0].status = 'error'
    expect(() => session.setSettled(true)).toThrow()
    meta.chats[0].status = 'idle'
    Object.assign(meta.chats[0], { queued: 2, queuePaused: true })
    expect(() => session.setSettled(true)).toThrow()
    expect(meta.settledAt).toBeUndefined()
  })

  it('brought back by hand, a session the 14-day rule would settle again counts as active', () => {
    const { session, meta } = open()
    meta.activityAt = Date.now() - SETTLE_AFTER_MS - 1
    session.setSettled(true)
    session.setSettled(false)
    expect(meta.activityAt).toBeGreaterThan(Date.now() - 1000)
  })

  it('undone right after a settle by hand, the session keeps its place', () => {
    const { session, meta } = open()
    const at = (meta.activityAt = Date.now() - 1000)
    session.setSettled(true)
    session.setSettled(false)
    expect(meta.activityAt).toBe(at)
  })
})

describe('a pull request', () => {
  /** A session in a separate copy, whose pull request reads return `states` one after the other. */
  function copy(...states: (('open' | 'merged' | 'closed') | null | undefined)[]) {
    const opened = open()
    opened.meta.worktree = { branch: 'fix-login', base: 'origin/main' }
    const read = vi.spyOn(nodeGit, 'pullRequestState')
    for (const state of states) read.mockResolvedValueOnce(state)
    return { ...opened, read }
  }
  afterEach(() => vi.restoreAllMocks())

  it('settles the session when one it saw open is merged or closed', async () => {
    for (const end of ['merged', 'closed'] as const) {
      const { session, meta, read } = copy('open', end)
      await session.readPullRequest()
      expect(meta.pullRequest).toBe('open')
      expect(meta.settledAt).toBeUndefined()
      await session.readPullRequest()
      expect(read).toHaveBeenCalledWith(meta.cwd)
      expect(meta.pullRequest).toBe(end)
      expect(meta.settledAt).toBeGreaterThan(0)
    }
  })

  it('settles from the header\'s reads too, and keeps the last state when one cannot be known', () => {
    const { session, meta } = copy()
    session.pullRequestSeen('open')
    session.pullRequestSeen(undefined)
    expect(meta.pullRequest).toBe('open')
    session.pullRequestSeen('merged')
    expect(meta.settledAt).toBeGreaterThan(0)
  })

  it('never settles from one first seen merged or closed (an old one on a reused branch name)', () => {
    for (const end of ['merged', 'closed'] as const) {
      const { session, meta } = copy()
      session.pullRequestSeen(end)
      session.pullRequestSeen(end)
      expect(meta.pullRequest).toBe(end)
      expect(meta.settledAt).toBeUndefined()
    }
    // Opened again on that branch, then merged: that one counts.
    const { session, meta } = copy()
    session.pullRequestSeen('merged')
    session.pullRequestSeen('open')
    session.pullRequestSeen('merged')
    expect(meta.settledAt).toBeGreaterThan(0)
  })

  it('stays unsettled after Unsettle or a new message: the change was seen once', () => {
    const { session, meta } = copy()
    session.pullRequestSeen('open')
    session.pullRequestSeen('merged')
    session.setSettled(false)
    session.pullRequestSeen('merged')
    expect(meta.settledAt).toBeUndefined()
    session.setSettled(true)
    session.activity('sent')
    session.pullRequestSeen('merged')
    expect(meta.settledAt).toBeUndefined()
  })

  it('lets the moment pass when the session needs the user, and waits for an agent at work', () => {
    const asks = copy()
    asks.session.pullRequestSeen('open')
    asks.meta.chats[0].status = 'error'
    asks.session.pullRequestSeen('merged')
    expect(asks.meta.pullRequest).toBe('merged')
    asks.meta.chats[0].status = 'idle'
    asks.session.pullRequestSeen('merged')
    expect(asks.meta.settledAt).toBeUndefined()

    const works = copy()
    works.session.pullRequestSeen('open')
    works.meta.chats[0].status = 'running'
    works.session.pullRequestSeen('merged')
    expect(works.meta.pullRequest).toBe('open')
    works.meta.chats[0].status = 'idle'
    works.session.pullRequestSeen('merged')
    expect(works.meta.settledAt).toBeGreaterThan(0)
  })

  it('reads again after the running read when asked meanwhile', async () => {
    const { session, meta, read } = copy('open', 'merged')
    const first = session.readPullRequest()
    const second = session.readPullRequest()
    await Promise.all([first, second])
    expect(read).toHaveBeenCalledTimes(2)
    expect(meta.settledAt).toBeGreaterThan(0)
  })

  it('is not read for a session in the project folder', async () => {
    const { session, meta } = open()
    const read = vi.spyOn(nodeGit, 'pullRequestState')
    await session.readPullRequest()
    session.pullRequestSeen('open')
    expect(read).not.toHaveBeenCalled()
    expect(meta.pullRequest).toBeUndefined()
  })
})

describe('the branch the Changes tab compares with', () => {
  it('is kept with the session, which choosing it does not count as work on', () => {
    const { session, meta } = open()
    const before = meta.updatedAt
    session.setTargetBranch('origin/develop')
    expect(meta).toMatchObject({ targetBranch: 'origin/develop', updatedAt: before })
  })
})

describe('the branch checked out in a separate copy', () => {
  /** A session in a separate copy on `fix-login`, whose HEAD the test writes. */
  function copy() {
    const opened = open()
    opened.meta.worktree = { branch: 'fix-login', base: 'origin/main' }
    mkdirSync(join(opened.meta.cwd, '.git'))
    const head = (to: string) => writeFileSync(join(opened.meta.cwd, '.git', 'HEAD'), to.startsWith('ref:') || /^[0-9a-f]+$/.test(to) ? `${to}\n` : `ref: refs/heads/${to}\n`)
    head('fix-login')
    return { ...opened, head }
  }

  it('follows a checkout and keeps the branch the session was created with', () => {
    const { session, meta, head, events } = copy()
    head('other')
    session.syncCheckedOut()
    expect(meta.worktree).toEqual({ branch: 'fix-login', base: 'origin/main', checkedOut: 'other' })
    expect(events).toContain('sessions.meta')
    expect(meta.updatedAt).toBe(0)
  })

  it('forgets it when the session\'s own branch is checked out again', () => {
    const { session, meta, head } = copy()
    head('other')
    session.syncCheckedOut()
    head('fix-login')
    session.syncCheckedOut()
    expect(meta.worktree).toEqual({ branch: 'fix-login', base: 'origin/main' })
  })

  it('names a detached HEAD by its short sha', () => {
    const { session, meta, head } = copy()
    head('0123456789abcdef0123456789abcdef01234567')
    session.syncCheckedOut()
    expect(meta.worktree?.checkedOut).toBe('0123456 (detached)')
  })

  it('is not fooled by a status read that overlaps the rename of the generated branch', async () => {
    const { session, meta, head } = copy()
    meta.worktree!.autoNamed = true
    let land: (name: string) => void = () => {}
    renameBranch.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)))
    const first = session.beforeFirstSend()
    // A status read lands after git renamed the branch, before the session knows its new name.
    head('fix-checkout')
    session.syncCheckedOut()
    expect(meta.worktree?.checkedOut).toBeUndefined()
    land('fix-checkout')
    await first
    expect(meta.worktree).toMatchObject({ branch: 'fix-checkout' })
    expect(meta.worktree?.checkedOut).toBeUndefined()
    // One started before the rename lands after it: HEAD says where the copy is.
    session.syncCheckedOut()
    expect(meta.worktree?.checkedOut).toBeUndefined()
  })

  it('never renames a branch that was there before the session', async () => {
    const { session, meta } = copy()
    meta.worktree = { ...meta.worktree!, existing: true, autoNamed: true }
    renameBranch.mockClear()
    await session.beforeFirstSend()
    expect(renameBranch).not.toHaveBeenCalled()
    expect(meta.worktree).toMatchObject({ branch: 'fix-login', existing: true })
  })

  it('never brings back a branch from a status read slower than a newer read of HEAD', () => {
    const { session, meta, head } = copy()
    head('other')
    session.turnEnded(meta.chats[0].id)
    expect(meta.worktree?.checkedOut).toBe('other')
    // The poll started on `other`, the copy moved to `third`, then the poll's answer lands: HEAD wins.
    head('third')
    session.syncCheckedOut()
    expect(meta.worktree?.checkedOut).toBe('third')
  })

  it('says nothing when HEAD did not move, and is read at a turn\'s end and before a message', () => {
    const { session, meta, head, events } = copy()
    session.syncCheckedOut()
    expect(events).toEqual([])
    head('other')
    session.turnEnded(meta.chats[0].id)
    expect(meta.worktree?.checkedOut).toBe('other')
    head('third')
    session.beforeSend(meta.chats[0].id, [])
    expect(meta.worktree?.checkedOut).toBe('third')
  })
})

describe('the Playwright configs of its folder', () => {
  const DEEP = join('envs', 'dev', 'app', 'tests', 'e2e', 'playwright.config.ts')
  const configIn = (cwd: string) => {
    mkdirSync(join(cwd, 'envs', 'dev', 'app', 'tests', 'e2e'), { recursive: true })
    writeFileSync(join(cwd, DEEP), '')
  }
  /** The walks queued so far have ended: one of another session's, queued after them, has. */
  const walked = () => open().session.syncTests()

  it("are looked for in the session's own folder at a turn's end, and gone when the config is", async () => {
    const { session, meta, events } = open()
    await session.syncTests()
    expect(meta.tests).toBeUndefined()
    expect(events).toEqual([])
    configIn(meta.cwd)
    session.turnEnded(meta.chats[0].id)
    await walked()
    expect(meta.tests).toEqual({ framework: 'playwright', configs: [DEEP] })
    expect(events).toContain('sessions.meta')
    expect(meta.updatedAt).toBe(0)
    rmSync(join(meta.cwd, 'envs'), { recursive: true })
    session.turnEnded(meta.chats[0].id)
    await walked()
    expect(meta.tests).toBeUndefined()
  })

  it('are looked for once before its first message this launch, then again when the branch checked out moves, in the project folder too', async () => {
    const { session, meta } = open()
    mkdirSync(join(meta.cwd, '.git'))
    const head = (branch: string) => writeFileSync(join(meta.cwd, '.git', 'HEAD'), `ref: refs/heads/${branch}\n`)
    head('acceptance-testing')
    configIn(meta.cwd)
    session.beforeSend(meta.chats[0].id, [])
    await walked()
    expect(meta.tests?.configs).toEqual([DEEP])
    rmSync(join(meta.cwd, 'envs'), { recursive: true })
    // Same branch: no walk.
    session.syncCheckedOut()
    await walked()
    expect(meta.tests?.configs).toEqual([DEEP])
    head('other')
    session.syncCheckedOut()
    await walked()
    expect(meta.tests).toBeUndefined()
    expect(meta.worktree).toBeUndefined()
  })

  it('are seeded without a word, and never looked for in a draft or after the session is gone', async () => {
    const { session, meta, events } = open()
    session.seedTests({ framework: 'playwright', configs: ['playwright.config.ts'] })
    expect(meta.tests?.configs).toEqual(['playwright.config.ts'])
    expect(events).toEqual([])
    // Seeded: shown or sent, it does not look again until something moves.
    session.lookForTestsOnce()
    await walked()
    expect(meta.tests?.configs).toEqual(['playwright.config.ts'])

    const draft = open()
    draft.meta.draft = { separate: false, git: false }
    configIn(draft.meta.cwd)
    await draft.session.syncTests()
    expect(draft.meta.tests).toBeUndefined()

    const gone = open()
    configIn(gone.meta.cwd)
    const pending = gone.session.syncTests()
    gone.session.dispose()
    await pending
    expect(gone.meta.tests).toBeUndefined()
  })
})

describe('the title', () => {
  /** Claude's answer, given when the test says so. */
  const answer = () => {
    let give: (title: string | null) => void = () => {}
    titleFromMessage.mockImplementationOnce(() => new Promise((resolve) => (give = resolve)))
    return (title: string | null) => give(title)
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

  it("is the first message's words at once, then the chat's agent's short title", async () => {
    const { session, meta, events } = open()
    const give = answer()
    session.adoptTitle('Need to create a bug ticket on Jira for the domains page, it fails', 'codex')
    expect(meta.title).toBe('Need to create a bug ticket on Jira for the doma')
    expect(titleFromMessage).toHaveBeenLastCalledWith(
      'Need to create a bug ticket on Jira for the domains page, it fails',
      expect.objectContaining({ provider: 'codex' })
    )
    give('Jira bug ticket for domains')
    await settle()
    expect(meta.title).toBe('Jira bug ticket for domains')
    expect(events).toContain('sessions.meta')
  })

  it('keeps a name the user gave meanwhile', async () => {
    const { session, meta } = open()
    const give = answer()
    session.adoptTitle('Check the cart totals', 'claude')
    session.rename('Cart')
    give('Cart totals check')
    await settle()
    expect(meta.title).toBe('Cart')
  })

  it("keeps the message's words when no agent gives one", async () => {
    const { session, meta } = open()
    const give = answer()
    session.adoptTitle('Check the cart totals', 'claude')
    give(null)
    await settle()
    expect(meta.title).toBe('Check the cart totals')
  })

  it('replaces "New app" (a blank No-project session) the same way', () => {
    const { session, meta } = open()
    meta.title = 'New app'
    session.adoptTitle('A habit tracker', 'claude')
    expect(meta.title).toBe('A habit tracker')
  })

  it('is asked only for a session still called "New session"', () => {
    const { session, meta } = open()
    meta.title = 'Cart'
    titleFromMessage.mockClear()
    session.adoptTitle('Check the cart totals', 'claude')
    expect(meta.title).toBe('Cart')
    expect(titleFromMessage).not.toHaveBeenCalled()
  })
})

describe("a run's note", () => {
  it("goes with its session's first chat only, before the slices'", () => {
    const { session, meta, manager } = open({ chats: 2 })
    const note = vi.fn(() => 'Nobody typed this.')
    ;(manager as unknown as { routines: object }).routines = { note }
    vi.spyOn(session.agentArtifacts, 'note').mockReturnValue('A file moved.')
    expect(session.sliceNotes(meta.chats[0].id)).not.toContain('Nobody')
    meta.routine = { id: 'r1', name: 'Tickets', run: 'run1', at: 1 }
    expect(session.sliceNotes(meta.chats[0].id)).toMatch(/^Nobody typed this\./)
    expect(session.sliceNotes(meta.chats[1].id)).not.toContain('Nobody')
    expect(note).toHaveBeenCalledExactlyOnceWith(meta.id)
  })
})
