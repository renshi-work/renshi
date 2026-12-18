import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import type { Attachable } from '../../shared/attachables'
import type { McpUrls } from '../../shared/core/app-servers'
import type { ProviderId, ToolImage } from '../../shared/core/agents'
import type { AgentProfile } from '../../shared/core/profiles'
import type { SessionMeta } from '../../shared/core/sessions'
import type { MessagePart, QueuedMessage, TranscriptItem } from '../../shared/core/transcript'
import type { ChatsEvents } from '../../shared/contracts/chats'
import type { Emitter } from '../../shared/ipc-contract'
import type { Runner, RunnerConnectors, RunnerHost, TurnErrorCause } from '../../features/agents/main'
import type { ChatApp, ChatConnector } from '../../features/apps/main'
import type { ResultStore } from '../../features/interactive-results/main'
import type { BrowserExtensions, BrowserTarget, SessionBrowsers } from '../../features/browsers/main'
import type { TurnTracer } from '../../features/tracing/main'
import type { Attachables } from '../sessions/attachables'
import type { FolderFacts } from '../sessions/briefing'
import type { Briefing, SectionId } from '../sessions/briefing-changes'
import type { FolderWrites } from './folder-writes'

/** What a chat's agent knows of its briefing (docs/adr/0010): never a secret's value. Replaced whole, never changed in place. */
export interface ChatKnowledge {
  /** Each section as the agent last heard of it. */
  known: Briefing
  /** The briefing its conversation started with, once it was told anything since. Null: unknown (a chat from before). */
  start?: Briefing | null
  /** Every section told since `start`: a copy of the conversation cut earlier may hold any of their versions. */
  told?: SectionId[]
  /** Sections it may have heard otherwise than `known` says (a message cut short, a branch): the next message says them whole. */
  unsure?: SectionId[]
  /** Its conversation was compacted since the last message: what it still has, which that message's changes are counted from. No section: nothing. */
  left?: Briefing
}

/** A chat's transcript and what goes out with its next message: its own file (`sessions/<id>/chats/<chatId>.json`, the session store). */
export interface StoredChat {
  items: TranscriptItem[]
  /** Ids of the artifacts that go out with the next message. */
  attached: string[]
  /** Messages sent while the agent worked, waiting for its turn to end (Chat.queue). */
  queue?: QueuedMessage[]
  /** The queue no longer goes out on its own (Stop, an error, a closed chat, a quit) until Resume. */
  queuePaused?: true
  /** Unset before the first message, and in a chat from before Renshi kept it until its next one. */
  knowledge?: ChatKnowledge
}

/** What a chat reads and changes of its session. */
export interface ChatSessionHost {
  /** The session's meta (the chat's own is in it, `meta.chats`). */
  readonly meta: SessionMeta
  /** Saves the session's file (its meta and the chats' meta) without telling the renderer. */
  save(): void
  /** The session (or the chat's meta in it) changed: saved, bumped and shown. */
  touch(): void
  /** Shows the session's meta again without bumping it (the context ring). */
  metaChanged(): void
  /** Saves the chat's own file (debounced). */
  saveChat(data: StoredChat): void
  /** Keeps the images a tool returned (base64) in the session's folder: what their row says of each. */
  keepToolImages(images: string[]): ToolImage[]
  /** The pages MCP servers shipped for the session's calls, and those calls' results (features/interactive-results). */
  results(): ResultStore
  /** A session still called "New session" is named after its first message. */
  adoptTitle(words: string): void
  /**
   * Only while the session is a draft: makes it a real one for this first message (its branch, copy and setup script;
   * `words` name it). Rejects when it could not, with nothing left behind: the message goes back to the composer.
   */
  readonly place?: (words: string, parts: MessagePart[]) => Promise<void>
  /** What the first message waits for: the branch named after the session, the setup script. */
  beforeFirstSend(): Promise<void>
  /** Whether another chat of the session had a message (a closed one did): `message_sent`'s `starts_session`. */
  othersStarted(): boolean
  /** A message is about to go out with these attachables: the session's slices fill and check them. */
  beforeSend(attachables: Attachable[]): void
  /** The session's slices' Catch-up notes for the message going out (each told once), "" for none. */
  sliceNotes(): string
  /** The chat's turn ended: the session's slices react (the artifacts folder is scanned again). */
  turnEnded(): void
  /**
   * The session's activity moves (`SessionMeta.activityAt`, the sidebar's order and time): a message was sent (which also
   * brings a settled session back), the agent stopped (done, stopped or failed) or asked the user something. Saved
   * with the chat's next touch, which the caller makes.
   */
  activity(what: 'sent' | 'stopped' | 'asked'): void
  /** Something the open chats' briefings may show changed: their Context tab reads again. `others` leaves this chat's alone. */
  briefingsChanged(scope: 'all' | 'others'): void
  /**
   * The session's folder now: what is checked out and, in the project folder, the other sessions with an agent working
   * there (a separate copy is the session's own: none), as the briefing names them.
   */
  folder(): FolderFacts
  /** The agents' changes to the session's working folder, shared by every chat working there (`folder-writes.ts`). */
  writes(): FolderWrites
}

/** The session's Attachables ledger, as a chat uses it (the ledger itself). */
export type ChatLedger = Pick<Attachables, 'find' | 'markSent' | 'changed' | 'sweepDetached'>

/** The installed apps' connectors a chat's agent gets, and its own servers left out for them. */
export interface ChatConnectors extends RunnerConnectors {
  servers: ChatConnector[]
}

/** What a chat tells the app around it. */
export interface ChatAppHost {
  /** A sound and a banner when the user is not looking at the chat. */
  notify(kind: 'finish' | 'approval', text: string): void
  /** The user is looking at this chat: its session is on screen and it is that session's active chat. */
  onScreen(): boolean
  /** An agent started or stopped working: the keep-awake follows, and the other sessions in its folder are told of it. */
  activityChanged(): void
  /** The user's own traces (features/tracing): `begin` gives a turn to feed, or undefined when it is not traced. */
  readonly tracer: TurnTracer
  /** A turn ended and a queued message goes out at once: the user is told nothing, a routine's run is over all the same. */
  wentOn(text: string): void
  /**
   * What the session's routine makes of a request: allowed already (`given`), the user can allow it for every run
   * (`possible`), only once (`never`). Undefined in any other session.
   */
  allowance(toolName: string, input: unknown): 'given' | 'possible' | 'never' | undefined
  /** "Allow for this routine": later runs are not asked either. Nothing in any other session. */
  allow(toolName: string, input: unknown): void
}

/** How a chat's agent runs and reaches the app's tools. */
export interface ChatAgentHost {
  /** A new agent process for the chat (`createRunner` of the agents feature; tests give a fake). */
  createRunner(provider: ProviderId, host: RunnerHost): Runner
  /** A digest of the agent's connection now (method, fields, keys): a process started on another one is restarted. */
  connection(provider: ProviderId): string
  /** The line under a failed turn's error when the installed agent is newer than the one Renshi was tested with. */
  errorNote(provider: ProviderId, error: string, cause?: TurnErrorCause): string | undefined
  /** The installed agent's version as last looked at (telemetry). */
  version(provider: ProviderId): string | undefined
  /** The app's MCP endpoints for this chat. */
  mcpUrls(): McpUrls
  /** Drops this chat's connections to the app's tool servers. */
  closeTools(): void
  /**
   * The installed apps' connectors this agent gets (at their address on the app's ToolServer), and its own servers to
   * leave out for them (`chatConnectors` of the apps feature). The runner and the briefing both read them.
   * `env`: what the agent runs with, which may move its own files.
   */
  connectors(provider: ProviderId, profile: AgentProfile, env: Record<string, string>): ChatConnectors
  /** The installed apps with a connector, whether this agent gets it or keeps its own (`chatApps`). */
  apps(provider: ProviderId, profile: AgentProfile, env: Record<string, string>): ChatApp[]
  /** The session's browsers. */
  browsers(): SessionBrowsers
  /** The window's Chrome extensions (what the agent's `request_browser_extension` asks to add or use); null without a window. */
  extensions(): BrowserExtensions | null
  /** A Playwright MCP server acting on `target`, with the session's secret variables (typed by name, redacted). */
  browserServer(target: BrowserTarget, secrets: Record<string, string>): Promise<Server>
}

/**
 * Everything a `Chat` reaches outside itself, grouped by kind of dependency. The session builds the real one
 * (`sessions/chat-host.ts`); `test-host.ts` gives a fake. Settings, telemetry, the briefing and context builders and `getProject` are module reads on purpose (chats/CLAUDE.md).
 * A new member goes in one of the groups.
 */
export interface ChatHost {
  readonly session: ChatSessionHost
  readonly ledger: ChatLedger
  readonly app: ChatAppHost
  readonly agent: ChatAgentHost
  /** The `chats` contract's events. */
  readonly emit: Emitter<ChatsEvents>
  /** The list of the chat's MCP servers changed (the `mcpServers` contract's event). */
  mcpServersChanged(): void
}
