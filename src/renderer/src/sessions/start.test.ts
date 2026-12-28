import '@/test-window-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { CreateSessionOptions, SessionMeta } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import type { AppObject } from '../../../features/apps/shared'
import { PROVIDER_IDS, startingModel, type AgentCatalogs, type ProviderStatus } from '../../../features/agents/shared'
import { DEFAULT_SETTINGS } from '../../../shared/settings'
import type { Settings } from '../../../shared/app-settings'
import type { AddProjectKind } from '@/lib/add-project'
import { unsentOf, type Unsent } from './unsent'
import { NO_PROJECT } from '../../../shared/core/no-project'
import type { NewSessionRetry } from '@/screens/NewSession'
import { createSessionStarter, type DraftDoc, type StarterPorts } from './start'

/** No agent's list read yet: the models are as saved. */
const CATALOGS = Object.fromEntries(PROVIDER_IDS.map((id) => [id, { state: 'loading', models: [], complete: false, remembered: [] }])) as unknown as AgentCatalogs

// Today's session start flows, as App.tsx ran them before they moved here (S1, R18–R21): which client call with which
// options, what goes in the draft, what is opened, and what happens with no agent, no project, a failed start or a
// dismissed project picker. Each test reads as a row: what the user did → the calls, in order.

type Call = [string, ...unknown[]]

const READY: ProviderStatus[] = [{ id: 'claude', installed: true, loggedIn: true, detail: '', connection: 'account', secrets: [] }]
const NONE_READY: ProviderStatus[] = [{ id: 'claude', installed: false, detail: '', connection: 'account', secrets: [] }]

const project = (path: string, git = true): Project => ({ path, name: path.slice(1), addedAt: 0, git })
const P1 = project('/p1')
const P2 = project('/p2')
const PLAIN = project('/plain', false)

const meta = (id: string, path = '/p1', title = 'New session'): SessionMeta =>
  ({ id, title, project: path, activeChat: `${id}-c1`, chats: [{ id: `${id}-c1`, createdAt: 0 }] }) as unknown as SessionMeta

/** The same, its first message not sent yet. */
const draftMeta = (id: string, path = '/p1') => ({ ...meta(id, path), draft: { separate: true, git: true } })

const ITEM = { title: 'Fix login', key: 'ENG-1', kind: 'issue', source: { app: 'linear' } } as unknown as AppObject
const ITEM2 = { title: 'Fix logout', key: 'ENG-2', kind: 'issue', source: { app: 'linear' } } as unknown as AppObject

interface State {
  settings?: Settings
  providers?: ProviderStatus[]
  projects?: Project[]
  sessions?: SessionMeta[]
  openMeta?: SessionMeta
  activeId?: string | null
  onSessionScreen?: boolean
  /** What the start-session picker answers. */
  pick?: Project | AddProjectKind | null
  hasCommits?: boolean
  /** The sidebar chip's project. */
  chip?: string | null
  /** The blank session main's quickStart answers with (default: one named 'blank' in the request's place). */
  blank?: SessionMeta
}

/** Fake ports recording each call; clients answer at once unless a test replaces them. */
function setup(state: State = {}) {
  const calls: Call[] = []
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      while (args.length && args[args.length - 1] === undefined) args.pop()
      calls.push([name, ...args])
    }
  const drafts = new Map<ChatId, DraftDoc>()
  // The pages with a view or a browser open in their workspace.
  const opened = new Set<string>()
  const kept = (u: Unsent) => drafts.has(u.chatId) || opened.has(u.id)
  let list: Unsent[] = []
  let created = 0
  let drafted = 0
  const ports: StarterPorts = {
    settings: () => state.settings ?? DEFAULT_SETTINGS,
    providers: () => state.providers ?? READY,
    catalogs: () => CATALOGS,
    projects: () => state.projects ?? [P1, P2],
    orderedProjects: () => state.projects ?? [P1, P2],
    sessions: () => state.sessions ?? [],
    openMeta: () => state.openMeta,
    activeId: () => state.activeId ?? null,
    onSessionScreen: () => state.onSessionScreen ?? false,
    open: async (...args) => record('open')(...args),
    leaveFor: record('leaveFor'),
    setNewScreen: record('setNewScreen'),
    showHome: record('showHome'),
    chipProject: () => state.chip ?? null,
    showAllProjects: record('showAllProjects'),
    showAgentSettings: record('showAgentSettings'),
    placeError: record('placeError'),
    askProject: async (...args) => {
      record('askProject')(...args)
      return state.pick ?? null
    },
    pickProject: async (projects) => {
      record('pickProject')(projects.map((p) => p.path))
      return (state.pick as Project | undefined) ?? null
    },
    rememberProject: record('rememberProject'),
    addProject: record('addProject'),
    drafts: {
      get: (id) => drafts.get(id),
      has: (id) => drafts.has(id),
      set: (id, doc) => void drafts.set(id, doc),
      put: (id, doc) => void drafts.set(id, doc),
      move: (from, to) => {
        record('drafts.move')(from, to)
        const draft = drafts.get(from)
        drafts.delete(from)
        if (draft) drafts.set(to, draft)
      },
      text: (prompt) => ({ text: prompt }),
      parts: (parts, title) => ({ parts: parts.map((p) => ('artifactId' in p ? `[${title(p.artifactId)}]` : p.text)).join('') })
    },
    unsent: {
      add: (m) => void (list = [...list.filter((u) => u.id !== m.id), { id: m.id, chatId: m.activeChat, project: m.project, at: list.length + 1 }]),
      of: (path) => unsentOf(list, path, kept),
      written: (id) => drafts.has(`${id}-c1` as ChatId),
      kept: (id) => drafts.has(`${id}-c1` as ChatId) || opened.has(id),
      sending: (id) => !!list.find((u) => u.id === id)?.sending,
      blank: () => list.filter((u) => !u.sending && !kept(u)).map((u) => u.id),
      send: async (...args) => {
        record('unsent.send')(...args)
        return true
      },
      forget: (id) => void (list = list.filter((u) => u.id !== id))
    },
    buildAppPrompt: (provider) => `/${provider}:build-app `,
    post: record('post'),
    toastError: record('toastError'),
    clients: {
      sessions: {
        quickStart: async (request: CreateSessionOptions) => {
          record('sessions.quickStart')(request)
          return state.blank ?? meta('blank', request.project)
        },
        draft: async (request: CreateSessionOptions) => {
          record('sessions.draft')(request)
          return draftMeta(`draft${++drafted}`, request.project)
        },
        moveDraft: async (id: string, path: string) => {
          record('sessions.moveDraft')(id, path)
          return draftMeta(id, path)
        },
        discardDraft: async (id: string) => record('sessions.discardDraft')(id),
        create: async (request: CreateSessionOptions) => {
          record('sessions.create')(request)
          return meta(`new${++created}`, request.project)
        },
        reconfigure: async (id: string, change: unknown) => {
          record('sessions.reconfigure')(id, change)
          return meta('moved')
        },
        rename: async (id: string, title: string) => record('sessions.rename')(id, title)
      },
      projects: {
        hasCommits: async (path: string) => {
          record('projects.hasCommits')(path)
          return state.hasCommits ?? true
        }
      },
      apps: {
        attachItem: async (chatId: ChatId, object: AppObject, started?: boolean) => {
          record('apps.attachItem')(chatId, object.key, started)
          return `item-${object.key}`
        },
        edit: async (installation: string, sessionId: string) => {
          record('apps.edit')(installation, sessionId)
          return { artifactId: 'app-folder' }
        }
      },
      chats: {
        activate: async (chatId: ChatId) => record('chats.activate')(chatId)
      }
    } as unknown as StarterPorts['clients']
  }
  const starter = createSessionStarter(ports)
  /** A draft opened before, with `words` in its box. */
  const unsent = (id: string, path: string, words?: string, more: Partial<Unsent> = {}) => {
    ports.unsent.add(draftMeta(id, path))
    list = list.map((u) => (u.id === id ? { ...u, ...more } : u))
    if (words) drafts.set(`${id}-c1` as ChatId, { text: words })
  }
  return { starter, ports, calls, drafts, opened, state, unsent, list: () => list.map((u) => u.id) }
}

/** What a blank session started in `path` asks main for. */
function blankRequest(path: string, settings = DEFAULT_SETTINGS, providers = READY): CreateSessionOptions {
  const model = startingModel(settings, providers, CATALOGS)
  return {
    project: path,
    provider: model.provider,
    model: model.model,
    effort: model.effort,
    fast: model.fast,
    permissionMode: settings.defaultPermissionMode,
    profile: settings.defaultProfile
  }
}

const names = (calls: Call[]) => calls.map((c) => c[0])
const settle = () => vi.runAllTimersAsync()

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('newSessionIn (a "New session" that names its project)', () => {
  it('opens the new session page of the project given: no session is created', async () => {
    const { starter, calls } = setup()
    starter.newSessionIn('/p2')
    await settle()
    expect(calls).toEqual([
      ['sessions.draft', blankRequest('/p2')],
      ['open', 'draft1']
    ])
  })

  it('in No project: its new session page', async () => {
    const { starter, calls } = setup()
    starter.newSessionIn(NO_PROJECT)
    await settle()
    expect(calls).toEqual([
      ['sessions.draft', blankRequest(NO_PROJECT)],
      ['open', 'draft1']
    ])
  })

  it('with no agent ready: Settings → Agents; with no project: home', async () => {
    const noAgent = setup({ providers: NONE_READY })
    noAgent.starter.newSessionIn('/p1')
    const noProject = setup({ projects: [] })
    noProject.starter.newSessionIn('/gone')
    await settle()
    expect(noAgent.calls).toEqual([['showAgentSettings']])
    expect(noProject.calls).toEqual([['showHome']])
  })
})

describe('newSession (the pencil, ⌘N, the palette)', () => {
  it('asks among several projects, the one on screen first, then opens the page of the one picked', async () => {
    const t = setup({ openMeta: meta('s9', '/p2'), pick: P1 })
    await t.starter.newSession()
    expect(t.calls).toEqual([
      ['pickProject', ['/p2', '/p1']],
      ['sessions.draft', blankRequest('/p1')],
      ['open', 'draft1']
    ])
  })

  it("the sidebar chip's project wins over the one on screen; else the latest is first", async () => {
    const chip = setup({ openMeta: meta('s9', '/p2') })
    await chip.starter.newSession({ current: '/p1' })
    expect(chip.calls).toEqual([['pickProject', ['/p1', '/p2']]])
    const recent = setup()
    await recent.starter.newSession()
    expect(recent.calls).toEqual([['pickProject', ['/p1', '/p2']]])
  })

  it('dismissed: nothing, whatever was typed in the palette', async () => {
    const t = setup({ pick: null })
    await t.starter.newSession({ text: 'Check the cart' })
    expect(names(t.calls)).toEqual(['pickProject'])
    expect(t.drafts.size).toBe(0)
  })

  it('one project: never asked; typed words are in the box', async () => {
    const t = setup({ projects: [P2] })
    await t.starter.newSession({ text: 'Check the cart' })
    expect(t.calls).toEqual([
      ['sessions.draft', blankRequest('/p2')],
      ['open', 'draft1']
    ])
    expect(t.drafts.get('draft1-c1' as ChatId)).toEqual({ text: 'Check the cart' })
  })

  it('the chip on No project: its page, not asked; a No-project session on screen: asked, the latest project first', async () => {
    const chip = setup({ chip: NO_PROJECT })
    await chip.starter.newSession({ current: NO_PROJECT, text: 'A timer app' })
    expect(chip.calls).toEqual([['sessions.draft', blankRequest(NO_PROJECT)], ['open', 'draft1']])
    expect(chip.drafts.get('draft1-c1' as ChatId)).toEqual({ text: 'A timer app' })
    const onScreen = setup({ openMeta: meta('app', NO_PROJECT) })
    await onScreen.starter.newSession()
    expect(onScreen.calls).toEqual([['pickProject', ['/p1', '/p2']]])
  })

  it('no agent ready: Settings → Agents; no project: home', async () => {
    const none = setup({ providers: NONE_READY })
    await none.starter.newSession()
    expect(none.calls).toEqual([['showAgentSettings']])
    const empty = setup({ projects: [] })
    await empty.starter.newSession()
    expect(empty.calls).toEqual([['showHome']])
  })
})

describe('moveDraft (the project under the message box)', () => {
  it('the message follows to the new project', async () => {
    const t = setup()
    t.unsent('here', '/p1', 'Hello')
    const before = vi.fn()
    expect(await t.starter.moveDraft(draftMeta('here'), P2, before)).toBe(true)
    expect(before).toHaveBeenCalledOnce()
    expect(t.calls).toEqual([['sessions.moveDraft', 'here', '/p2']])
    expect(t.ports.unsent.of('/p2')?.id).toBe('here')
    expect(t.ports.unsent.of('/p1')).toBeUndefined()
  })

  it('a message already waits there: that one opens, both keep their words and projects', async () => {
    const t = setup()
    t.unsent('here', '/p1', 'Hello')
    t.unsent('there', '/p2', 'Other')
    const before = vi.fn()
    expect(await t.starter.moveDraft(draftMeta('here'), P2, before)).toBe(false)
    expect(before).not.toHaveBeenCalled()
    expect(t.calls).toEqual([['open', 'there']])
    expect([t.ports.unsent.of('/p1')?.id, t.ports.unsent.of('/p2')?.id]).toEqual(['here', 'there'])
    expect([...t.drafts.values()]).toEqual([{ text: 'Hello' }, { text: 'Other' }])
  })

  it('the same project: nothing; refused: the error dialog, the message where it was', async () => {
    const t = setup()
    t.unsent('here', '/p1', 'Hello')
    expect(await t.starter.moveDraft(draftMeta('here'), P1, () => {})).toBe(false)
    expect(t.calls).toEqual([])
    t.ports.clients.sessions.moveDraft = async () => {
      throw new Error('That folder is gone')
    }
    expect(await t.starter.moveDraft(draftMeta('here'), P2, () => {})).toBe(false)
    expect(t.calls).toEqual([['placeError', 'That folder is gone']])
    expect(t.ports.unsent.of('/p1')?.id).toBe('here')
  })
})

describe('openDraft (the new session page)', () => {
  it('a project that holds an unsent message opens it, the failed one first; another project gets its own page', async () => {
    const t = setup()
    t.unsent('kept', '/p1', 'Half a message')
    await t.starter.openDraft(P1)
    expect(t.calls).toEqual([['open', 'kept']])
    t.unsent('newer', '/p1', 'Typed later')
    t.unsent('failed', '/p1', 'Could not be sent', { at: 0, failed: 9 })
    await t.starter.openDraft(P1)
    expect(t.calls.at(-1)).toEqual(['open', 'failed'])
    await t.starter.openDraft(P2)
    expect(t.calls.slice(-2)).toEqual([['sessions.draft', blankRequest('/p2')], ['open', 'draft1']])
    expect(t.drafts.size).toBe(3)
  })

  it('one being created is not a message to come back to', async () => {
    const t = setup()
    t.unsent('sent', '/p1', 'Next message', { sending: true })
    await t.starter.openDraft(P1)
    expect(names(t.calls)).toEqual(['sessions.draft', 'open'])
  })

  it('on screen already: only the caret comes back; its project empty elsewhere starts over', async () => {
    const t = setup({ onSessionScreen: true, openMeta: draftMeta('here') })
    t.unsent('here', '/p1')
    await t.starter.openDraft(P1)
    expect(t.calls).toEqual([['post', 'here', { kind: 'show-chat', chatId: 'here-c1' }]])
    const left = setup({ onSessionScreen: false, openMeta: draftMeta('here') })
    left.unsent('here', '/p1')
    await left.starter.openDraft(P1)
    expect(left.calls).toEqual([
      ['sessions.draft', blankRequest('/p1')],
      ['open', 'draft1'],
      ['sessions.discardDraft', 'here']
    ])
    expect(left.list()).toEqual(['draft1'])
  })

  it('a page with a view or a browser open is kept like one with words: never dropped, its project\'s message', async () => {
    const t = setup({ onSessionScreen: false, openMeta: draftMeta('here') })
    t.unsent('here', '/p1')
    t.opened.add('here')
    await t.starter.openDraft(P2)
    expect(names(t.calls)).not.toContain('sessions.discardDraft')
    expect(t.list()).toEqual(['here', 'draft1'])
    await t.starter.openDraft(P1)
    expect(t.calls.at(-1)).toEqual(['open', 'here'])
    const shown = setup({ onSessionScreen: true, openMeta: draftMeta('here') })
    shown.unsent('here', '/p1')
    shown.unsent('older', '/p1', 'Words', { at: 0, failed: 1 })
    shown.opened.add('here')
    await shown.starter.openDraft(P1)
    expect(shown.calls).toEqual([['post', 'here', { kind: 'show-chat', chatId: 'here-c1' }]])
  })

  it('an app\'s message goes in a page with only a view open', async () => {
    const t = setup({ onSessionScreen: true, openMeta: draftMeta('here') })
    t.unsent('here', '/p1')
    t.opened.add('here')
    expect(await t.starter.openDraft(P1, { prompt: 'Hello' })).toBe('here')
    expect(t.drafts.get('here-c1' as ChatId)).toEqual({ text: 'Hello' })
  })

  it('a message goes in the empty page on screen, never over words already written', async () => {
    const empty = setup({ onSessionScreen: true, openMeta: draftMeta('here') })
    empty.unsent('here', '/p1')
    expect(await empty.starter.openDraft(P1, { prompt: 'Hello' })).toBe('here')
    expect(empty.drafts.get('here-c1' as ChatId)).toEqual({ text: 'Hello' })
    expect(names(empty.calls)).not.toContain('sessions.draft')
    const written = setup({ onSessionScreen: true, openMeta: draftMeta('here') })
    written.unsent('here', '/p1', 'Mine')
    expect(await written.starter.openDraft(P1, { prompt: 'Hello' })).toBe('draft1')
    expect(written.drafts.get('here-c1' as ChatId)).toEqual({ text: 'Mine' })
    expect(written.drafts.get('draft1-c1' as ChatId)).toEqual({ text: 'Hello' })
    expect(names(written.calls)).not.toContain('sessions.discardDraft')
  })

  it('a page that cannot open: the error screen, its message kept for Try again', async () => {
    const t = setup()
    const draft = t.ports.clients.sessions.draft
    t.ports.clients.sessions.draft = async () => {
      throw new Error('That folder is gone')
    }
    const message = { prompt: 'Hello' }
    expect(await t.starter.openDraft(P1, message)).toBeUndefined()
    expect(t.calls.at(-1)).toEqual(['leaveFor', { state: 'error', project: P1, error: 'That folder is gone', retry: { kind: 'draft', message } }])
    t.ports.clients.sessions.draft = draft
    await t.starter.retry(P1, { kind: 'draft', message })
    expect(t.drafts.get('draft1-c1' as ChatId)).toEqual({ text: 'Hello' })
  })

  it('a navigation in between: not opened, its message kept', async () => {
    const t = setup()
    const draft = t.ports.clients.sessions.draft
    t.ports.clients.sessions.draft = async (request) => {
      t.starter.cancel()
      return draft(request)
    }
    await t.starter.openDraft(P1, { prompt: 'Hello' })
    expect(names(t.calls)).toEqual(['sessions.draft'])
    expect(t.ports.unsent.of('/p1')?.id).toBe('draft1')
  })
})

describe('quickStart', () => {
  it('shows "Starting a session…" only for a real wait (150 ms)', async () => {
    const { starter, ports, calls } = setup()
    let answer!: (m: SessionMeta) => void
    ports.clients.sessions.quickStart = () => new Promise((resolve) => (answer = resolve))
    const started = starter.quickStart(P1)
    await vi.advanceTimersByTimeAsync(149)
    expect(names(calls)).not.toContain('leaveFor')
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toContainEqual(['leaveFor', { state: 'creating', project: P1, separate: true }])
    answer(meta('blank'))
    await started
    expect(calls.at(-1)).toEqual(['open', 'blank'])
  })

  it('a quick answer never shows it', async () => {
    const { starter, calls } = setup()
    await starter.quickStart(P1)
    await settle()
    expect(names(calls)).toEqual(['projects.hasCommits', 'sessions.quickStart', 'open'])
  })

  it('a separate copy only for a git project with commits and the default on', async () => {
    const slow = (s: ReturnType<typeof setup>) => (s.ports.clients.sessions.quickStart = () => new Promise(() => {}))
    const noCommits = setup({ hasCommits: false })
    slow(noCommits)
    void noCommits.starter.quickStart(P1)
    const plain = setup()
    slow(plain)
    void plain.starter.quickStart(PLAIN)
    const off = setup({ settings: { ...DEFAULT_SETTINGS, projects: { '/p1': { worktrees: false } } } as Settings })
    slow(off)
    void off.starter.quickStart(P1)
    await vi.advanceTimersByTimeAsync(150)
    expect(noCommits.calls).toContainEqual(['leaveFor', { state: 'creating', project: P1, separate: false }])
    expect(plain.calls).toContainEqual(['leaveFor', { state: 'creating', project: PLAIN, separate: false }])
    expect(names(plain.calls)).not.toContain('projects.hasCommits')
    expect(names(off.calls)).not.toContain('projects.hasCommits')
    expect(off.calls).toContainEqual(['leaveFor', { state: 'creating', project: P1, separate: false }])
  })

  it('a navigation in between (cancel) means it is not opened', async () => {
    const { starter, ports, calls } = setup()
    let answer!: (m: SessionMeta) => void
    ports.clients.sessions.quickStart = () => new Promise((resolve) => (answer = resolve))
    const started = starter.quickStart(P1)
    starter.cancel()
    answer(meta('blank'))
    expect(await started).toEqual(meta('blank'))
    await settle()
    expect(names(calls)).not.toContain('open')
    expect(names(calls)).not.toContain('leaveFor')
  })

  it('writes the message in the blank session\'s draft, unless it holds one', async () => {
    const { starter, drafts } = setup()
    await starter.quickStart(P1, { prompt: 'Hello' })
    expect(drafts.get('blank-c1' as ChatId)).toEqual({ text: 'Hello' })
    drafts.set('blank-c1' as ChatId, { text: 'Hello' })
    await starter.quickStart(P1, { prompt: 'Hello' })
    expect(drafts.get('blank-c1' as ChatId)).toEqual({ text: 'Hello' })
  })

  it('a blank session holding a different draft: the message gets a session of its own', async () => {
    const { starter, calls, drafts } = setup()
    drafts.set('blank-c1' as ChatId, { text: 'Something else' })
    const started = await starter.quickStart(P1, { prompt: 'Hello' })
    expect(started?.id).toBe('new1')
    expect(calls).toContainEqual(['sessions.create', blankRequest('/p1')])
    expect(drafts.get('new1-c1' as ChatId)).toEqual({ text: 'Hello' })
    expect(calls.at(-1)).toEqual(['open', 'new1'])
  })

  it('no message: a different draft stays where it is', async () => {
    const { starter, calls, drafts } = setup()
    drafts.set('blank-c1' as ChatId, { text: 'Something else' })
    await starter.quickStart(P1)
    expect(names(calls)).not.toContain('sessions.create')
  })

  it('the agent not ready: the error screen with Try again', async () => {
    // Try again on the error screen comes here whatever the agents' state.
    const { starter, calls } = setup({ providers: NONE_READY })
    const message = { prompt: 'Hi' }
    expect(await starter.quickStart(P1, message)).toBeUndefined()
    expect(names(calls)).not.toContain('sessions.quickStart')
    expect(calls.at(-1)).toEqual([
      'leaveFor',
      {
        state: 'error',
        project: P1,
        error: 'That agent is not ready. Install it and sign in, then check Settings → Agents.',
        retry: { kind: 'blank', message }
      }
    ])
  })

  it('a failed start: the error screen, unless the user went elsewhere', async () => {
    const failed = setup()
    failed.ports.clients.sessions.quickStart = async () => {
      throw new Error('No disk')
    }
    await failed.starter.quickStart(P1)
    expect(failed.calls.at(-1)).toEqual(['leaveFor', { state: 'error', project: P1, error: 'No disk', retry: { kind: 'blank' } }])
    const left = setup()
    left.ports.clients.sessions.quickStart = async () => {
      left.starter.cancel()
      throw new Error('No disk')
    }
    await left.starter.quickStart(P1)
    await settle()
    expect(names(left.calls)).not.toContain('leaveFor')
  })
})

describe('startSession (a first message sent: the setup session)', () => {
  const request: CreateSessionOptions = { ...blankRequest('/p1'), prompt: '/renshi:set-up-project' }

  it('shows "Starting a session…", creates, opens', async () => {
    const { starter, calls } = setup()
    expect((await starter.startSession(request))?.id).toBe('new1')
    expect(calls).toEqual([
      ['leaveFor', { state: 'creating', project: P1, separate: true }],
      ['sessions.create', request],
      ['open', 'new1']
    ])
  })

  it('the folder mode asked for wins over the project default', async () => {
    const { starter, calls } = setup()
    await starter.startSession({ ...request, worktree: false })
    expect(calls[0]).toEqual(['leaveFor', { state: 'creating', project: P1, separate: false }])
  })

  it('no such project: home', async () => {
    const { starter, calls } = setup()
    await starter.startSession({ ...request, project: '/gone' })
    expect(calls).toEqual([['showHome']])
  })

  it('a navigation in between: not opened', async () => {
    const { starter, ports, calls } = setup()
    const create = ports.clients.sessions.create
    ports.clients.sessions.create = async (r) => {
      starter.cancel()
      return create(r)
    }
    await starter.startSession(request)
    expect(names(calls)).not.toContain('open')
  })

  it('a failed start: the error screen in place, with Try again', async () => {
    const { starter, ports, calls } = setup()
    ports.clients.sessions.create = async () => {
      throw new Error('Worktree failed')
    }
    await starter.startSession(request)
    expect(calls.at(-1)).toEqual([
      'setNewScreen',
      { state: 'error', project: P1, error: 'Worktree failed', retry: { kind: 'create', request } }
    ])
  })
})

describe('retry (Try again on the error screen)', () => {
  it('a blank session starts again with its message; a created one is created again', async () => {
    const { starter, calls } = setup()
    await starter.retry(P2, { kind: 'blank', message: { prompt: 'Hi' } })
    expect(calls).toContainEqual(['sessions.quickStart', blankRequest('/p2')])
    const request = { ...blankRequest('/p1'), prompt: 'Go' }
    await starter.retry(P1, { kind: 'create', request })
    expect(calls).toContainEqual(['sessions.create', request])
  })
})

describe('enterProject (a project added, its setup skipped)', () => {
  it('its new session page; with no agent ready, home', async () => {
    const { starter, calls } = setup()
    starter.enterProject(P2)
    await settle()
    expect(calls).toContainEqual(['sessions.draft', blankRequest('/p2')])
    const none = setup({ providers: NONE_READY })
    none.starter.enterProject(P2)
    expect(none.calls).toEqual([['showHome']])
  })
})

describe('reconfigure (a blank session\'s environment or folder)', () => {
  it('made again elsewhere: the draft moves, the new one opens, its deletion is not "go home"', async () => {
    const { starter, ports, calls, drafts } = setup({ activeId: 'blank' })
    drafts.set('blank-c1' as ChatId, { text: 'Draft' })
    const reconfigure = ports.clients.sessions.reconfigure
    let replacing = false
    ports.clients.sessions.reconfigure = async (id, change) => {
      replacing = starter.isReplacing('blank')
      return reconfigure(id, change)
    }
    await starter.reconfigure(meta('blank'), { environment: 'staging' })
    expect(replacing).toBe(true)
    expect(starter.isReplacing('blank')).toBe(false)
    expect(calls).toEqual([
      ['sessions.reconfigure', 'blank', { environment: 'staging' }],
      ['drafts.move', 'blank-c1', 'moved-c1'],
      ['open', 'moved']
    ])
    expect(drafts.get('moved-c1' as ChatId)).toEqual({ text: 'Draft' })
  })

  it('changed in place: nothing else; another session on screen: not opened; refused: the error dialog', async () => {
    const inPlace = setup({ activeId: 'moved' })
    await inPlace.starter.reconfigure(meta('moved'), { environment: 'staging' })
    expect(names(inPlace.calls)).toEqual(['sessions.reconfigure'])
    const elsewhere = setup({ activeId: 'other' })
    await elsewhere.starter.reconfigure(meta('blank'), { environment: 'staging' })
    expect(names(elsewhere.calls)).toEqual(['sessions.reconfigure', 'drafts.move'])
    const refused = setup({ activeId: 'blank' })
    refused.ports.clients.sessions.reconfigure = async () => {
      throw new Error('Dirty worktree')
    }
    await refused.starter.reconfigure(meta('blank'), { environment: 'staging' })
    expect(refused.calls).toEqual([['placeError', 'Dirty worktree']])
    expect(refused.starter.isReplacing('blank')).toBe(false)
  })
})

describe('startFromApp (an app\'s startSession)', () => {
  it('no agent ready: Settings → Agents', async () => {
    const { starter, calls } = setup({ providers: NONE_READY })
    expect(await starter.startFromApp([ITEM])).toBeUndefined()
    expect(calls).toEqual([['showAgentSettings']])
  })

  it('the project the app chose is not asked', async () => {
    const { starter, calls } = setup()
    expect(await starter.startFromApp([ITEM], { project: '/p2', prompt: ' Fix it ' })).toBe('draft1')
    expect(names(calls)).not.toContain('askProject')
    expect(calls).toContainEqual(['sessions.draft', blankRequest('/p2')])
    expect(calls.filter((c) => c[0] === 'apps.attachItem')).toHaveLength(1)
  })

  it('one project: not asked', async () => {
    const { starter, calls } = setup({ projects: [P2] })
    await starter.startFromApp([ITEM])
    expect(names(calls)).not.toContain('askProject')
    expect(calls).toContainEqual(['sessions.draft', blankRequest('/p2')])
  })

  it('asked, the session on screen\'s project passed; the pick remembered', async () => {
    const { starter, calls } = setup({ pick: P2, onSessionScreen: true, openMeta: meta('s1', '/p1') })
    await starter.startFromApp([ITEM])
    expect(calls[0]).toEqual(['askProject', [ITEM], '/p1'])
    expect(calls[1]).toEqual(['rememberProject', [ITEM], '/p2'])
    expect(calls).toContainEqual(['sessions.draft', blankRequest('/p2')])
  })

  it('off the session screen no current project is passed', async () => {
    const { starter, calls } = setup({ pick: P2, onSessionScreen: false, openMeta: meta('s1', '/p1') })
    await starter.startFromApp([ITEM])
    expect(calls[0]).toEqual(['askProject', [ITEM]])
  })

  it('the picker dismissed: nothing', async () => {
    const { starter, calls } = setup({ pick: null })
    expect(await starter.startFromApp([ITEM])).toBeUndefined()
    expect(names(calls)).toEqual(['askProject'])
  })

  it('a project added from the picker: it goes on there; none added: nothing', async () => {
    const { starter, calls } = setup({ pick: 'folder' })
    const started = starter.startFromApp([ITEM])
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.at(-1)).toEqual(['addProject', 'folder'])
    expect(starter.projectAdded(PLAIN)).toBe(true)
    expect(await started).toBe('draft1')
    expect(calls).toContainEqual(['sessions.draft', blankRequest('/plain')])
    // Nobody waits any more: the next project added is App's (Set up ‹project›).
    expect(starter.projectAdded(P1)).toBe(false)
    const none = setup({ pick: 'clone' })
    const dismissed = none.starter.startFromApp([ITEM])
    await vi.advanceTimersByTimeAsync(0)
    none.starter.noProjectAdded()
    expect(await dismissed).toBeUndefined()
    expect(names(none.calls)).toEqual(['askProject', 'addProject'])
  })

  it('items: their pills first, then the app\'s words, in the box; the app is told at Send only', async () => {
    const { starter, calls, drafts } = setup({ projects: [P1] })
    await starter.startFromApp([ITEM, ITEM2], { prompt: 'Look at these' })
    expect(calls.filter((c) => c[0] === 'apps.attachItem')).toEqual([
      ['apps.attachItem', 'draft1-c1', 'ENG-1'],
      ['apps.attachItem', 'draft1-c1', 'ENG-2']
    ])
    expect(drafts.get('draft1-c1' as ChatId)).toEqual({ parts: '[ENG-1 Fix login] [ENG-2 Fix logout] Look at these' })
  })

  it('with send: the page opens on the message sent (pills only with no words), nothing in the box', async () => {
    const { starter, calls, drafts } = setup({ projects: [P1] })
    const page = { id: 'draft1', chatId: 'draft1-c1', name: 'p1' }
    expect(await starter.startFromApp([ITEM], { prompt: 'Fix it', send: true })).toBe('draft1')
    expect(calls.slice(-2)).toEqual([
      ['unsent.send', page, { parts: '[ENG-1 Fix login] Fix it' }, [{ artifactId: 'item-ENG-1' }, { text: ' Fix it' }], 'app_button'],
      ['open', 'draft1']
    ])
    expect(drafts.size).toBe(0)
    const bare = setup({ projects: [P1] })
    await bare.starter.startFromApp([ITEM], { send: true })
    expect(bare.calls).toContainEqual(['unsent.send', page, { parts: '[ENG-1 Fix login]' }, [{ artifactId: 'item-ENG-1' }], 'app_button'])
    const words = setup({ projects: [P1] })
    await words.starter.startFromApp([], { prompt: 'Triage', send: true })
    expect(words.calls).toContainEqual(['unsent.send', page, { text: 'Triage' }, [{ text: 'Triage' }], 'app_button'])
    expect(names(words.calls)).not.toContain('sessions.create')
  })

  it('no items: the words in the box; nothing given, the page alone', async () => {
    const words = setup({ projects: [P1] })
    expect(await words.starter.startFromApp([], { prompt: 'Triage' })).toBe('draft1')
    expect(words.drafts.get('draft1-c1' as ChatId)).toEqual({ text: 'Triage' })
    const bare = setup({ projects: [P1] })
    await bare.starter.startFromApp([], { send: true })
    expect(names(bare.calls)).toEqual(['sessions.draft', 'open'])
    expect(bare.drafts.size).toBe(0)
  })
})

describe('buildApp ("Create app")', () => {
  it('No project\'s new session page on the default profile, its message calling build-app; nothing created', async () => {
    const { starter, drafts, calls } = setup({ sessions: [{ ...meta('old', NO_PROJECT), chats: [{ id: 'old-c1', createdAt: 5, profile: 'builtin:general' }] } as unknown as SessionMeta] })
    starter.buildApp()
    await settle()
    expect(calls).toEqual([
      ['sessions.draft', blankRequest(NO_PROJECT)],
      ['open', 'draft1']
    ])
    expect(drafts.get('draft1-c1' as ChatId)).toEqual({ text: '/claude:build-app ' })
  })

  it('works with no project added', async () => {
    const { starter, calls } = setup({ projects: [] })
    starter.buildApp()
    await settle()
    expect(calls[0]).toEqual(['sessions.draft', blankRequest(NO_PROJECT)])
  })

  it('opens the one already started again, as it is', async () => {
    const t = setup({ sessions: [meta('app', NO_PROJECT)] })
    t.unsent('started', NO_PROJECT, '/codex:build-app a timer')
    t.starter.buildApp()
    await settle()
    expect(t.calls).toEqual([['open', 'started']])
    expect(t.drafts.get('started-c1' as ChatId)).toEqual({ text: '/codex:build-app a timer' })
  })

  it('another message waiting there gets no words of it; with no other way back to it, it opens instead', async () => {
    const reachable = setup({ sessions: [meta('app', NO_PROJECT)] })
    reachable.unsent('other', NO_PROJECT, 'Something else')
    reachable.starter.buildApp()
    await settle()
    expect(reachable.calls).toEqual([['sessions.draft', blankRequest(NO_PROJECT)], ['open', 'draft1']])
    expect(reachable.drafts.get('other-c1' as ChatId)).toEqual({ text: 'Something else' })
    const only = setup()
    only.unsent('other', NO_PROJECT, 'Something else')
    only.starter.buildApp()
    await settle()
    expect(only.calls).toEqual([['open', 'other']])
  })

  it('the chip on a project goes back to All projects; on No project or All projects it stays', async () => {
    for (const [chip, reset] of [['/p1', true], [NO_PROJECT, false], [null, false]] as const) {
      const { starter, calls } = setup({ chip })
      starter.buildApp()
      await settle()
      expect(names(calls).includes('showAllProjects'), String(chip)).toBe(reset)
    }
  })

  it('a failed start: the error screen with no project, and Try again starts in No project again', async () => {
    const { starter, ports, calls } = setup()
    ports.clients.sessions.draft = async () => {
      throw new Error('~/renshi/no-project is inside a git repository.')
    }
    starter.buildApp()
    await settle()
    const error = calls.find((c) => c[0] === 'leaveFor')![1] as { project?: Project; retry: NewSessionRetry }
    expect(error).toMatchObject({ state: 'error', error: '~/renshi/no-project is inside a git repository.' })
    expect(error.project).toBeUndefined()
    const retried = setup()
    await retried.starter.retry(error.project, error.retry)
    expect(retried.calls[0]).toEqual(['sessions.draft', blankRequest(NO_PROJECT)])
  })

  it('no agent ready: Settings → Agents', () => {
    const none = setup({ providers: NONE_READY })
    none.starter.buildApp()
    expect(none.calls).toEqual([['showAgentSettings']])
  })
})

describe('editApp ("Edit with the agent")', () => {
  const installation = { id: 'i1', name: 'Linear' } as Parameters<ReturnType<typeof setup>['starter']['editApp']>[0]

  it('a session in No project with the app as a folder artifact, renamed, opened, then the artifact posted to it', async () => {
    const { starter, calls, drafts } = setup({ chip: '/p2' })
    await starter.editApp(installation)
    expect(calls.slice(0, 2)).toEqual([['showAllProjects'], ['sessions.quickStart', blankRequest(NO_PROJECT)]])
    expect(drafts.get('blank-c1' as ChatId)).toEqual({ text: 'Change the app "Linear": ' })
    expect(calls.slice(-4)).toEqual([
      ['apps.edit', 'i1', 'blank'],
      ['sessions.rename', 'blank', 'Edit Linear'],
      ['open', 'blank'],
      ['post', 'blank', { kind: 'open-artifact', id: 'app-folder' }]
    ])
  })

  it('the app could not be opened: a toast', async () => {
    const { starter, ports, calls } = setup()
    ports.clients.apps.edit = async () => {
      throw new Error('Gone')
    }
    await starter.editApp(installation, 'Make it blue')
    expect(calls.at(-1)).toEqual(['toastError', 'Could not open Linear to edit it', 'Gone'])
  })

  it('no agent ready, or no session: nothing more; no project added is fine', async () => {
    const none = setup({ providers: NONE_READY })
    await none.starter.editApp(installation)
    expect(none.calls).toEqual([['showAgentSettings']])
    const empty = setup({ projects: [] })
    await empty.starter.editApp(installation)
    expect(names(empty.calls)).toEqual(['sessions.quickStart', 'open', 'apps.edit', 'sessions.rename', 'open', 'post'])
    const failed = setup()
    failed.ports.clients.sessions.quickStart = async () => {
      throw new Error('No disk')
    }
    await failed.starter.editApp(installation)
    expect(names(failed.calls)).not.toContain('apps.edit')
  })
})

describe('attachObject (Attach to chat)', () => {
  const s1 = meta('s1', '/p1', 'Fix login')
  const s2 = { ...meta('s2', '/p1', 'Checkout'), chats: [{ id: 's2-c1', name: 'Chat 1' }, { id: 's2-c2', name: 'Reproduce' }] } as unknown as SessionMeta

  it('into a chat of another session: attached there, nothing moves; the answer names it for the toast', async () => {
    const { starter, calls } = setup({ sessions: [s1, s2], activeId: 's1', onSessionScreen: true, openMeta: s1 })
    expect(await starter.attachObject(ITEM, 's2-c2' as ChatId)).toEqual({ session: 's2', chat: 's2-c2', name: 'Checkout › Reproduce', shown: false })
    expect(calls).toEqual([['apps.attachItem', 's2-c2', 'ENG-1']])
  })

  it('into a chat of the session on screen: the chat is activated, its composer takes the caret', async () => {
    const onS2 = { ...s2, activeChat: 's2-c1' } as unknown as SessionMeta
    const { starter, calls } = setup({ sessions: [s1, onS2], activeId: 's2', onSessionScreen: true, openMeta: onS2 })
    expect(await starter.attachObject(ITEM, 's2-c2' as ChatId)).toMatchObject({ chat: 's2-c2', shown: true })
    expect(calls).toEqual([
      ['apps.attachItem', 's2-c2', 'ENG-1'],
      ['chats.activate', 's2-c2'],
      ['post', 's2', { kind: 'focus-chat', chat: 's2-c2' }]
    ])
  })

  it('no chat named: into the chat on screen', async () => {
    const { starter, calls } = setup({ sessions: [s1, s2], activeId: 's1', onSessionScreen: true, openMeta: s1 })
    expect(await starter.attachObject(ITEM)).toEqual({ session: 's1', chat: 's1-c1', name: 'Fix login', shown: true })
    expect(calls).toEqual([
      ['apps.attachItem', 's1-c1', 'ENG-1'],
      ['post', 's1', { kind: 'focus-chat', chat: 's1-c1' }]
    ])
  })

  it("no chat on screen, or 'new': a session starts with it, as an app's startSession (the project asked, the draft not sent)", async () => {
    const off = setup({ sessions: [s1, s2], activeId: null, onSessionScreen: false, openMeta: s1, pick: P2 })
    expect(await off.starter.attachObject(ITEM)).toBeUndefined()
    expect(names(off.calls)).toEqual(['askProject', 'rememberProject', 'sessions.draft', 'apps.attachItem', 'open'])
    expect(off.calls).toContainEqual(['sessions.draft', blankRequest('/p2')])
    expect(names(off.calls)).not.toContain('unsent.send')
    const fresh = setup({ sessions: [s1, s2], activeId: 's1', onSessionScreen: true, openMeta: s1, projects: [P1] })
    expect(await fresh.starter.attachObject(ITEM, 'new')).toBeUndefined()
    expect(fresh.calls.filter((c) => c[0] === 'apps.attachItem')).toEqual([['apps.attachItem', 'draft1-c1', 'ENG-1']])
  })

  it('a chat that is gone: nothing', async () => {
    const { starter, calls } = setup({ sessions: [s1], activeId: 's1', onSessionScreen: true, openMeta: s1 })
    expect(await starter.attachObject(ITEM, 's9-c1' as ChatId)).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('the new session page on screen: into its unsent message, named or not, the caret after the pill', async () => {
    const page = draftMeta('d1')
    const { starter, calls } = setup({ sessions: [s1, s2], activeId: 'd1', onSessionScreen: true, openMeta: page })
    expect(await starter.attachObject(ITEM)).toEqual({ session: 'd1', chat: 'd1-c1', name: 'New session', shown: true })
    expect(await starter.attachObject(ITEM2, 'd1-c1' as ChatId)).toMatchObject({ chat: 'd1-c1', shown: true })
    expect(calls).toEqual([
      ['apps.attachItem', 'd1-c1', 'ENG-1'],
      ['post', 'd1', { kind: 'focus-chat', chat: 'd1-c1' }],
      ['apps.attachItem', 'd1-c1', 'ENG-2'],
      ['post', 'd1', { kind: 'focus-chat', chat: 'd1-c1' }]
    ])
  })

  it('a page whose message is being sent takes nothing: named, nothing happens; unnamed, a session starts with the item', async () => {
    const sending = setup({ sessions: [s1], activeId: 'd1', onSessionScreen: true, openMeta: draftMeta('d1'), projects: [P1] })
    sending.unsent('d1', '/p1', 'Fix it', { sending: true })
    expect(await sending.starter.attachObject(ITEM, 'd1-c1' as ChatId)).toBeUndefined()
    expect(sending.calls).toEqual([])
    expect(await sending.starter.attachObject(ITEM)).toBeUndefined()
    expect(sending.calls.filter((c) => c[0] === 'apps.attachItem')).toEqual([['apps.attachItem', 'draft1-c1', 'ENG-1']])
  })

  it('a page left for another screen (Settings, an app full window) is no chat to attach to', async () => {
    const { starter, calls } = setup({ sessions: [s1], activeId: 'd1', onSessionScreen: false, openMeta: draftMeta('d1') })
    expect(await starter.attachObject(ITEM, 'd1-c1' as ChatId)).toBeUndefined()
    expect(calls).toEqual([])
  })
})

describe('showChat (Open on the "Attached" toast)', () => {
  const s1 = meta('s1')
  const s2 = { ...meta('s2'), chats: [{ id: 's2-c1' }, { id: 's2-c2' }] } as unknown as SessionMeta

  it('opens its session on it, the caret in its composer', async () => {
    const { starter, calls } = setup({ sessions: [s1, s2], activeId: 's1', onSessionScreen: true, openMeta: s1 })
    await starter.showChat('s2-c2' as ChatId)
    expect(calls).toEqual([
      ['open', 's2'],
      ['chats.activate', 's2-c2'],
      ['post', 's2', { kind: 'focus-chat', chat: 's2-c2' }]
    ])
  })

  it('its session on screen: only the chat; a session off screen (an app full window) opens again', async () => {
    const shown = setup({ sessions: [s1, s2], activeId: 's2', onSessionScreen: true, openMeta: s2 })
    await shown.starter.showChat('s2-c1' as ChatId)
    expect(shown.calls).toEqual([['post', 's2', { kind: 'focus-chat', chat: 's2-c1' }]])
    const away = setup({ sessions: [s1, s2], activeId: 's2', onSessionScreen: false, openMeta: s2 })
    await away.starter.showChat('s2-c1' as ChatId)
    expect(names(away.calls)).toEqual(['open', 'post'])
  })
})
