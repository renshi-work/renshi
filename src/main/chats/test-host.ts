import type { Attachable } from '../../shared/attachables'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { MessagePart } from '../../shared/core/transcript'
import type { Runner, RunnerChange, RunnerHost } from '../../features/agents/main'
import type { BrowserTarget, SessionBrowsers } from '../../features/browsers/main'
import type { ChatConnector } from '../../features/apps/main'
import type { ResultStore } from '../../features/interactive-results/main'
import type { ResultSource } from '../../features/interactive-results/shared'
import type { FolderFacts } from '../sessions/briefing'
import { Attachables } from '../sessions/attachables'
import { FolderWrites } from './folder-writes'
import type { ChatHost, StoredChat } from './host'
import type { MessageOrigin } from '../../shared/core/telemetry'

// A chat reads the agents' own files (its MCP servers): never the computer's in a test.
for (const variable of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'COPILOT_HOME']) process.env[variable] = '/nowhere'

/**
 * A test's stand-in for the agent's process: it records what it was sent and how it was stopped, and ends a turn only
 * when the test says so (`finish`), as a real agent reports the end of its turn through `host.turnEnded`. Like one, it
 * reads the briefing when it starts and says when a conversation began with it.
 */
export interface FakeRunner extends Runner {
  readonly host: RunnerHost
  /** The briefing it read at its start (its system prompt, or what its conversation's first message began with). */
  briefing?: string
  /** Each message, as `send` got it. */
  readonly sent: Array<{ text: string; images?: string[] }>
  /** Each change `update` got (a `live` one only). */
  readonly changes: RunnerChange[]
  interrupts: number
  disposed: boolean
  /** The agent reports its turn's end (`error`: it ended in one). */
  finish(error?: string): void
}

export interface FakeRunnerOptions {
  /** `update` applies model and permission changes to the live process (Claude Code does). */
  live?: boolean
  /** What a live change waits for (the agent answering). */
  takesChange?: () => Promise<void>
  /** `interrupt` ends the turn at once, with the error the agent reports for a cut (default true). */
  endOnInterrupt?: boolean
  /** Runs when a message reaches the agent, before it has it (a test makes it throw). */
  onSend?: () => void
  /** The pages its MCP servers ship (`Runner.pages`); none by default. */
  pages?: ResultSource
}

export function fakeRunner(host: RunnerHost, options: FakeRunnerOptions = {}): FakeRunner {
  const runner: FakeRunner = {
    host,
    sent: [],
    changes: [],
    interrupts: 0,
    disposed: false,
    async send(text, images) {
      const begins = !host.chat.providerSessionId
      if (runner.briefing === undefined) {
        host.prepareContext()
        runner.briefing = host.briefing()
      }
      options.onSend?.()
      if (begins) {
        host.setProviderSessionId('conversation-1')
        host.briefingDelivered()
      }
      runner.sent.push(images?.length ? { text, images } : { text })
    },
    async interrupt() {
      runner.interrupts++
      if (options.endOnInterrupt !== false) host.turnEnded('error during execution')
    },
    dispose() {
      runner.disposed = true
    },
    finish(error) {
      host.turnEnded(error)
    },
    async stopSubagent() {},
    async checkMcpServers() {},
    ...(options.pages && { pages: options.pages }),
    ...(options.live ? { update: async (change: RunnerChange) => (await options.takesChange?.(), runner.changes.push(change) > 0) } : {})
  }
  return runner
}

export interface FakeChatHostOptions {
  /** The session's meta (a separate copy by default, so no git is read). */
  session?: Partial<SessionMeta>
  /** The chat's meta. */
  chat?: Partial<ChatMeta>
  /** The session's attachables. */
  attachables?: Attachable[]
  /** The chat is on screen (default false). */
  onScreen?: boolean
  /** What the session's routine makes of a request (`ChatAppHost.allowance`). No routine by default. */
  allowance?: ChatHost['app']['allowance']
  /** The runners `createRunner` gives. */
  runner?: FakeRunnerOptions
  /** What the first message waits for (the setup script); resolves at once by default. */
  beforeFirstSend?: () => Promise<void>
  /** The session is a draft until this resolves (`ChatSessionHost.place`). */
  place?: (words: string, parts: MessagePart[]) => Promise<void>
  /** The installed apps' connectors the chat's agent gets (none by default); a function, when they change. */
  connectors?: ChatConnector[] | (() => ChatConnector[])
  /** The agent's connection digest (`ChatAgentHost.connection`): change it to see the next message restart the process. */
  connection?: () => string
  /** The line under a failed turn's error (`ChatAgentHost.errorNote`). None by default. */
  errorNote?: ChatHost['agent']['errorNote']
  /** The project folder now (its branch, the sessions working there); asked at each message. Nothing by default. */
  folder?: () => FolderFacts
  /** The working folder's changes (another chat's host may share it); a new one by default. */
  writes?: FolderWrites
  /** Runs inside the session's `beforeSend` (a test makes it throw). */
  beforeSend?: (ids: string[]) => void
  /** The slices' Catch-up notes at each message (`ChatSessionHost.sliceNotes`); none by default. */
  sliceNotes?: () => string
  /** Its turns are traced: the tracer's calls are recorded (`tracer.begin`, `tracer.item`, `tracer.usage`, `tracer.end`). Not traced by default. */
  traced?: boolean
  /** `ChatSessionHost.othersStarted`: another chat of the session had a message. */
  othersStarted?: boolean
  /** The session's saved pages and results (`ChatSessionHost.results`); a test that shows none gets a store that throws. */
  results?: ResultStore
}

/** One call the host saw, in order: `[name, argument]` (`emit.item` for an event, `ledger.markSent`, `app.notify`…). */
export type HostCall = [string, unknown?]

export interface FakeChatHost {
  host: ChatHost
  meta: ChatMeta
  data: StoredChat
  session: SessionMeta
  /** The real ledger over the fake session file. */
  ledger: Attachables
  /** Every runner made, oldest first. */
  runners: FakeRunner[]
  /** Every call, in order. */
  calls: HostCall[]
  /** The calls named `name`, their arguments. */
  callsOf(name: string): unknown[]
  /** Whether the chat is on screen from now on. */
  setOnScreen(onScreen: boolean): void
}

/**
 * A `ChatHost` for `chat.test.ts`: one session with this chat, its real Attachables ledger over an in-memory session
 * file, fake runners, and every call recorded in order. No Electron, no disk (the ledger's folders point nowhere).
 */
export function fakeChatHost(options: FakeChatHostOptions = {}): FakeChatHost {
  const chatId = 's1-c1' as ChatId
  const meta: ChatMeta = {
    id: chatId,
    sessionId: 's1',
    name: 'Chat 1',
    autoName: true,
    slot: 1,
    provider: 'claude',
    permissionMode: 'ask',
    model: 'claude-opus-5-5',
    effort: 'medium',
    status: 'idle',
    profile: 'builtin:qa',
    createdAt: 0,
    lastActiveAt: 0,
    ...options.chat
  }
  const session: SessionMeta = {
    id: 's1',
    title: 'New session',
    project: '/work/shop',
    cwd: '/work/shop-copy',
    worktree: { branch: 'renshi/one', base: 'main' },
    files: 'session',
    environment: { id: 'default', name: 'Default' },
    createdAt: 0,
    updatedAt: 0,
    chats: [meta],
    activeChat: chatId,
    ...options.session
  } as SessionMeta
  const data: StoredChat = { items: [], attached: [] }
  const writes = options.writes ?? new FolderWrites()
  const calls: HostCall[] = []
  const call = (name: string, arg?: unknown) => calls.push(arg === undefined ? [name] : [name, arg])
  const ledger = new Attachables(
    { artifacts: [...(options.attachables ?? [])], chats: { [chatId]: data } },
    { deleted: () => {}, forget: () => {}, changed: () => {}, filesDir: () => '/nowhere' }
  )
  const runners: FakeRunner[] = []
  let onScreen = options.onScreen ?? false
  const emit = new Proxy({} as ChatHost['emit'], {
    get: (_, event: string) => (payload: unknown) => call(`emit.${event}`, payload)
  })
  let draft = !!options.place
  const place = async (words: string, parts: MessagePart[]) => {
    call('session.place', { words, parts })
    await options.place?.(words, parts)
    draft = false
  }
  const host: ChatHost = {
    session: {
      get meta() {
        return session
      },
      save: () => call('session.save'),
      touch: () => call('session.touch'),
      metaChanged: () => call('session.metaChanged'),
      saveChat: () => call('session.saveChat'),
      // As ToolImages names them, without their data in the recorded call.
      keepToolImages: (images) => {
        call('session.keepToolImages', images.length)
        return images.map((_, i) => ({ file: `image-${i}.png`, width: 4, height: 3 }))
      },
      results: () => {
        if (!options.results) throw new Error('This test keeps no pages.')
        return options.results
      },
      adoptTitle: (words) => call('session.adoptTitle', words),
      get place() {
        return draft ? place : undefined
      },
      beforeFirstSend: async () => {
        call('session.beforeFirstSend')
        await options.beforeFirstSend?.()
      },
      beforeSend: (list) => {
        call('session.beforeSend', list.map((a) => a.id))
        options.beforeSend?.(list.map((a) => a.id))
      },
      sliceNotes: () => options.sliceNotes?.() ?? '',
      othersStarted: () => !!options.othersStarted,
      turnEnded: () => call('session.turnEnded'),
      activity: (what) => call('session.activity', what),
      briefingsChanged: (scope) => call('session.briefingsChanged', scope),
      folder: () => options.folder?.() ?? { peers: [] },
      writes: () => writes
    },
    ledger: {
      find: (id) => ledger.find(id),
      markSent: (list) => {
        call('ledger.markSent', list.map((a) => a.id))
        ledger.markSent(list)
      },
      changed: () => call('ledger.changed'),
      sweepDetached: () => {
        call('ledger.sweepDetached')
        ledger.sweepDetached()
      }
    },
    app: {
      notify: (kind, text) => call('app.notify', { kind, text }),
      onScreen: () => onScreen,
      activityChanged: () => call('app.activityChanged'),
      tracer: {
        begin: (turn) => {
          if (!options.traced) return undefined
          call('tracer.begin', turn)
          return {
            item: (item) => call('tracer.item', item),
            usage: (usage) => call('tracer.usage', usage),
            end: (outcome) => call('tracer.end', outcome)
          }
        }
      },
      wentOn: (text) => call('app.wentOn', { text }),
      allowance: (toolName, input) => options.allowance?.(toolName, input),
      allow: (toolName, input) => call('app.allow', { toolName, input })
    },
    agent: {
      createRunner: (provider, runnerHost) => {
        call('agent.createRunner', provider)
        const runner = fakeRunner(runnerHost, options.runner)
        runners.push(runner)
        return runner
      },
      connection: () => options.connection?.() ?? '',
      errorNote: (...args) => options.errorNote?.(...args),
      version: () => '1.2.3',
      mcpUrls: () => ({ browser: 'http://mcp/browser', report: 'http://mcp/report', settings: 'http://mcp/settings', apps: 'http://mcp/app', token: '' }),
      closeTools: () => call('agent.closeTools'),
      connectors: () => ({ servers: (typeof options.connectors === 'function' ? options.connectors() : options.connectors) ?? [], exclude: [] }),
      apps: () => [],
      browsers: () => ({}) as SessionBrowsers,
      extensions: () => null,
      browserServer: (target: BrowserTarget) => {
        call('agent.browserServer', target)
        return Promise.reject(new Error('No browser in this test.'))
      }
    },
    emit,
    mcpServersChanged: () => call('mcpServersChanged')
  }
  return {
    host,
    meta,
    data,
    session,
    ledger,
    runners,
    calls,
    callsOf: (name) => calls.filter(([n]) => n === name).map(([, arg]) => arg),
    setOnScreen: (value) => {
      onScreen = value
    }
  }
}

/** A person's message sent with the message box: what most tests send. */
export const BOX: MessageOrigin = { by: 'user', via: 'message_box' }
