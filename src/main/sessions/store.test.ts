import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type * as Fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectFileComment } from '../../features/project-files/shared'
import type { ChatId } from '../../shared/core/ids'
import { FILES_FOLDER, LEGACY_FILES_FOLDER } from '../../shared/core/legacy-names'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.dir } }))
// A disk that refuses the next n renames (full, or a file held open).
const refuse = vi.hoisted(() => ({ rename: 0 }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof Fs>()
  return {
    ...fs,
    renameSync: (...args: Parameters<typeof fs.renameSync>) => {
      if (refuse.rename > 0) {
        refuse.rename--
        throw Object.assign(new Error('ENOSPC: no space left on device, rename'), { code: 'ENOSPC' })
      }
      return fs.renameSync(...args)
    }
  }
})
userData.dir = mkdtempSync(join(tmpdir(), 'renshi-sessions-'))

const { flushSessions, loadSessions, migrateV1, saveChat, saveSession } = await import('./store')
const { setCorruptListener } = await import('../platform')

const CHAT = 's1-c1' as ChatId
const sessionsDir = () => join(userData.dir, 'sessions')
const chatsDir = () => join(sessionsDir(), 's1', 'chats')
const chatFile = () => join(chatsDir(), `${CHAT}.json`)
const userMessage = (text: string) => ({ kind: 'user' as const, id: text, text, ts: 1 })

function writeSession(chatPatch: Record<string, unknown> = {}, metaPatch: Record<string, unknown> = {}) {
  mkdirSync(chatsDir(), { recursive: true })
  const chat = { id: CHAT, sessionId: 's1', name: 'Chat 1', slot: 1, provider: 'claude', permissionMode: 'ask', status: 'idle', createdAt: 1, lastActiveAt: 2, ...chatPatch }
  const meta = { id: 's1', title: 'Checkout', cwd: '/work/shop', project: '/work/shop', createdAt: 1, updatedAt: 2, chats: [chat], activeChat: CHAT, ...metaPatch }
  writeFileSync(join(sessionsDir(), 's1.json'), JSON.stringify({ version: 2, meta, findings: [], artifacts: [] }))
}

describe('a chat transcript that cannot be read', () => {
  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), 'renshi-sessions-'))
  })

  it('is kept aside at load, and the chat’s next save never writes over it', () => {
    writeSession()
    writeFileSync(chatFile(), '{"items": [{"kind": "user", "text": "Test the che')
    const [session] = loadSessions()
    expect(session!.chats[CHAT]).toEqual({ items: [], attached: [] })
    const [copy] = readdirSync(chatsDir()).filter((f) => f.startsWith(`${CHAT}.json.corrupt-`))
    expect(copy).toBeDefined()

    saveChat('s1', CHAT, { items: [userMessage('again')], attached: [] })
    flushSessions()
    expect(JSON.parse(readFileSync(chatFile(), 'utf8')).items).toEqual([userMessage('again')])
    expect(readFileSync(join(chatsDir(), copy!), 'utf8')).toBe('{"items": [{"kind": "user", "text": "Test the che')
  })
})

describe('loading a session', () => {
  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), 'renshi-sessions-'))
  })

  it("keeps nothing of a run in flight, and copies the chat's queue (paused) into its meta", () => {
    writeSession({ status: 'running', waiting: true, waitingFor: 'question', turnStartedAt: 5, queued: 3 })
    const queue = [{ id: 'q1', parts: [{ text: 'Next' }], createdAt: 1 }]
    writeFileSync(chatFile(), JSON.stringify({ items: [], attached: [], queue }))
    const [chat] = loadSessions()[0]!.meta.chats
    expect(chat).toMatchObject({ status: 'idle', waiting: false, queued: 1, queuePaused: true })
    expect(chat).not.toHaveProperty('waitingFor')
    expect(chat).not.toHaveProperty('turnStartedAt')
  })

  it('a session saved before `activityAt` takes its last change as its last activity; a later one keeps its own', () => {
    writeSession()
    expect(loadSessions()[0]!.meta.activityAt).toBe(2)
    writeSession({}, { activityAt: 1 })
    expect(loadSessions()[0]!.meta.activityAt).toBe(1)
  })

  it('reads the paths saved under the files folder’s old name with the new one once that folder is gone', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'renshi-cwd-'))
    mkdirSync(join(cwd, FILES_FOLDER))
    const shot = (folder: string) => join(cwd, folder, 'captures', 'c1')
    writeSession({}, { cwd, project: cwd })
    const file = join(sessionsDir(), 's1.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), artifacts: [{ kind: 'capture', id: 'c1', dir: shot(LEGACY_FILES_FOLDER) }] }))
    writeFileSync(chatFile(), JSON.stringify({ items: [{ ...userMessage('Look'), artifacts: [{ kind: 'capture', id: 'c1', dir: shot(LEGACY_FILES_FOLDER) }] }], attached: [] }))

    const [session] = loadSessions()
    expect(session!.artifacts).toEqual([{ kind: 'capture', id: 'c1', dir: shot(FILES_FOLDER) }])
    expect(session!.chats[CHAT]!.items[0]).toMatchObject({ artifacts: [{ dir: shot(FILES_FOLDER) }] })
  })

  it('keeps the comments on project files; a file from before them has none', () => {
    writeSession()
    const [session] = loadSessions()
    expect(session!.fileComments).toEqual([])
    const comment: ProjectFileComment = { id: 'c-1', path: 'src/pay.ts', anchor: { type: 'line', line: 4, end: 6, text: 'pay()' }, body: 'Why twice?', createdAt: 0, status: 'open', replies: [] }
    session!.fileComments.push(comment)
    saveSession(session!)
    flushSessions()
    expect(loadSessions()[0]!.fileComments).toEqual([comment])
  })

  it('moves no working folder’s files folder while the data folder is not the default one', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'renshi-cwd-'))
    mkdirSync(join(cwd, LEGACY_FILES_FOLDER))
    writeSession({}, { cwd, project: cwd })
    loadSessions()
    expect(readdirSync(cwd)).toEqual([LEGACY_FILES_FOLDER])
  })

  it('keeps what the chat’s agent knows; one of another shape counts as none', () => {
    writeSession()
    const briefing = (text: string) => ({ sections: [{ id: 'instructions' as const, text, facts: { text } }] })
    const knowledge = { known: briefing('Be brief.'), start: briefing('Be thorough.'), left: briefing('Be thorough.'), told: ['instructions' as const], unsure: ['instructions' as const] }
    saveChat('s1', CHAT, { items: [], attached: [], knowledge })
    flushSessions()
    expect(loadSessions()[0]!.chats[CHAT]).toEqual({ items: [], attached: [], knowledge })
    for (const broken of [{ known: 'x' }, { ...knowledge, start: {} }, { ...knowledge, unsure: 'x' }, {}, 3]) {
      writeFileSync(chatFile(), JSON.stringify({ items: [], attached: [], knowledge: broken }))
      expect(loadSessions()[0]!.chats[CHAT]).toEqual({ items: [], attached: [] })
    }
  })

  it('a chat with nothing queued has no queue in its meta', () => {
    writeSession({ queued: 2, queuePaused: true })
    const [chat] = loadSessions()[0]!.meta.chats
    expect(chat.queued).toBeUndefined()
    expect(chat.queuePaused).toBeUndefined()
  })
})

describe('a session file that cannot be read', () => {
  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), 'renshi-sessions-'))
  })
  afterEach(() => setCorruptListener(() => {}))

  it('is kept aside and named, and the other sessions still load', () => {
    writeSession()
    const broken = join(sessionsDir(), 's2.json')
    writeFileSync(broken, '{"version": 2, "meta": {"id": "s2", ')
    const heard: string[] = []
    setCorruptListener((problem) => heard.push(problem.file))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(loadSessions().map((s) => s.meta.id)).toEqual(['s1'])
    const [copy] = readdirSync(sessionsDir()).filter((f) => f.startsWith('s2.json.corrupt-'))
    expect(readFileSync(join(sessionsDir(), copy!), 'utf8')).toBe('{"version": 2, "meta": {"id": "s2", ')
    expect(heard).toEqual([broken])
    vi.restoreAllMocks()
  })

  it('is kept aside when it parses but is not a session', () => {
    mkdirSync(sessionsDir(), { recursive: true })
    writeFileSync(join(sessionsDir(), 's3.json'), '{"version": 2, "meta": {"id": "s3"}}')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(loadSessions()).toEqual([])
    expect(readdirSync(sessionsDir()).filter((f) => f.startsWith('s3.json.corrupt-'))).toHaveLength(1)
    vi.restoreAllMocks()
  })
})

describe('a save the disk refuses', () => {
  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), 'renshi-sessions-'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    refuse.rename = 0
  })

  it('is tried again, with the latest content, and logged once', () => {
    refuse.rename = 2
    saveChat('s1', CHAT, { items: [userMessage('first')], attached: [] })
    expect(() => vi.advanceTimersByTime(600)).not.toThrow()
    saveChat('s1', CHAT, { items: [userMessage('first'), userMessage('second')], attached: [] })
    vi.advanceTimersByTime(5_000)
    expect(console.error).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5_000)
    expect(JSON.parse(readFileSync(chatFile(), 'utf8')).items).toEqual([userMessage('first'), userMessage('second')])
  })

  it('at quit, is logged and the others still saved', () => {
    refuse.rename = 1
    saveChat('s1', CHAT, { items: [userMessage('one')], attached: [] })
    saveChat('s1', 's1-c2' as ChatId, { items: [userMessage('two')], attached: [] })
    expect(() => flushSessions()).not.toThrow()
    expect(JSON.parse(readFileSync(join(chatsDir(), 's1-c2.json'), 'utf8')).items).toEqual([userMessage('two')])
  })
})

/** A session file from before chats: agent settings and transcript on the session, recordings not yet artifacts. */
function v1Session() {
  return {
    meta: {
      id: 's1',
      title: 'Checkout',
      cwd: '/work/shop',
      createdAt: 100,
      updatedAt: 200,
      provider: 'codex',
      permissionMode: 'acceptEdits',
      model: 'gpt-5',
      effort: 'high',
      providerSessionId: 'thread-1',
      unread: true,
      status: 'running',
      waiting: true
    },
    items: [
      { kind: 'user', id: 'u1', text: 'Test   the checkout', time: 110, recordings: [{ id: 'r1', dir: '/rec/r1', startedAt: 105 }] },
      { kind: 'assistant', id: 'a1', text: 'Done.', time: 120 }
    ],
    findings: [{ id: 'f1', kind: 'bug', title: 'Total is wrong' }],
    pendingRecordings: [{ id: 'r2', dir: '/rec/r2', startedAt: 130, createdAt: 131 }]
  }
}

describe('migrateV1', () => {
  const { file, chat } = migrateV1(v1Session() as never)
  const [meta] = file.meta.chats

  it('moves the agent settings to one chat, `<id>-c1`, named after the first message', () => {
    expect(file.meta.activeChat).toBe('s1-c1')
    expect(meta).toMatchObject({ id: 's1-c1', sessionId: 's1', slot: 1, name: 'Test the checkout', autoName: true, provider: 'codex', permissionMode: 'acceptEdits', model: 'gpt-5', effort: 'high', providerSessionId: 'thread-1', unread: true, status: 'idle' })
    expect(file.meta).not.toHaveProperty('provider')
    expect(file.meta).not.toHaveProperty('status')
    expect(file.meta).not.toHaveProperty('waiting')
  })

  it('keeps the browser partition of before the rename, so its sign-ins survive', () => {
    expect(meta!.browserPartition).toBe('persist:oc-s1')
  })

  it('takes the folder as the project of a session from before projects', () => {
    expect(file.meta.project).toBe('/work/shop')
  })

  it('makes recordings artifacts: sent ones on their message, pending ones attached to the next', () => {
    const sent = chat.items[0] as { artifacts?: { id: string; kind: string; createdAt: number; capturedIn?: string }[] }
    expect(sent.artifacts).toEqual([expect.objectContaining({ id: 'r1', kind: 'recording', createdAt: 105, capturedIn: 's1-c1' })])
    expect(sent).not.toHaveProperty('recordings')
    expect(file.artifacts.map((a) => [a.id, a.kind, (a as { capturedIn?: string }).capturedIn])).toEqual([
      ['r1', 'recording', 's1-c1'],
      ['r2', 'recording', 's1-c1']
    ])
    expect(chat.attached).toEqual(['r2'])
  })

  it('gives every finding the chat', () => {
    expect(file.findings).toEqual([expect.objectContaining({ id: 'f1', chatId: 's1-c1' })])
  })
})
