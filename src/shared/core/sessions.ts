/**
 * Sessions and their chats: the stored meta, the live state, and the options they are made with.
 */
import type { AgentArtifact, ArtifactComment } from '../../features/agent-artifacts/shared'
import type { ProjectFileComment } from '../../features/project-files/shared'
import type { SessionAppItem } from '../../features/apps/shared'
import type { BrowserState, SessionBrowser } from '../../features/browsers/shared'
import type { Finding, FindingCounts } from '../../features/findings/shared'
import type { ProjectTests } from '../../features/tests/shared'
import type { Attachable } from '../attachables'
import type { BackgroundTask, ContextUsage, PermissionMode, ProviderId, TurnUsage } from './agents'
import type { BrowserId, ChatId } from './ids'
import type { AgentProfile } from './profiles'
import type { SentVia } from './telemetry'
import type { PermissionRequest, QueuedMessage, TranscriptItem } from './transcript'
import type { Worktree } from './worktree'

export { worktreeBranch, type Worktree } from './worktree'

export type SessionStatus = 'idle' | 'running' | 'error'

/** One conversation with an agent inside a session; each has its own agent process and browser. */
export interface ChatMeta {
  id: ChatId
  sessionId: string
  name: string
  /** The name was generated (from its first message), not typed by the user. */
  autoName: boolean
  /** Its number in the session (1, 2, 3…), kept while the chat exists; picks its colour. */
  slot: number
  provider: ProviderId
  model?: string
  /** Reasoning effort passed to the agent; empty means the agent's default. Kept on a model without effort levels, which runs without one. */
  effort?: string
  /** Fast mode: faster output from the same model, for a model that has it. */
  fast?: boolean
  /** The mode its agent runs with: one it offers (`agentPermission`). Every gate reads this one. */
  permissionMode: PermissionMode
  /** The mode the user chose, when the agent or model does not offer it: back on one that does, the chat runs with it again. */
  chosenPermission?: PermissionMode
  status: SessionStatus
  /** The agent is blocked on a permission prompt. Never persisted as true. */
  waiting?: boolean
  /** What the agent waits for while `waiting`: leave to use a tool, or the user's answer to its questions. */
  waitingFor?: 'approval' | 'question'
  /** When the current turn started, while `status` is 'running' (the sidebar's "Working 12m"). */
  turnStartedAt?: number
  /** How many messages wait in the chat's queue (a copy of `ChatData.queue`'s length, for the sidebar). */
  queued?: number
  /** The queue stopped going out on its own (a copy of `ChatData.queuePaused`, for the sidebar). */
  queuePaused?: boolean
  /** The agent finished a turn while the user was looking elsewhere. */
  unread?: boolean
  /** Claude session id / Codex thread id, used to resume the conversation. */
  providerSessionId?: string
  /** How full the agent's context window was after its last model call. Unset until the first one. */
  contextUsage?: ContextUsage
  /**
   * Claude Code's running totals for the conversation `conversation` at its last turn (it reports totals, not each
   * turn's share): what the next turn of a resumed conversation is counted from.
   */
  usageTotals?: TurnUsage & { conversation: string }
  /** The findings this chat's agent recorded. */
  counts?: FindingCounts
  /**
   * The partition of the chat's own browser from before session browsers (cookies, storage): it opens again as a
   * legacy browser driven by the chat until the chat is deleted. Chats created since have none.
   */
  browserPartition?: string
  createdAt: number
  lastActiveAt: number
  /** Set while the chat is closed (kept, reopenable). */
  closedAt?: number
  /**
   * Legacy, read once: a hash of the briefing its agent last got, from before Renshi kept the briefing itself
   * (`StoredChat.knowledge`, main's chats/host.ts). Both go at the chat's next message.
   */
  briefingHash?: string
  briefingStale?: boolean
  /**
   * The AgentProfile it was started with (its instructions; a `tools` field saved by older versions is ignored); 'none' (NO_PROFILE_ID): the CLI with nothing of Renshi's profiles, plus what the user set up (project settings). Unset: the QA
   * agent (chats from before agents). Only changeable until the first message.
   */
  profile?: string
  /**
   * A copy of that agent taken at the first message: the chat runs with it for good, whatever happens to the agent in
   * Settings (edited or deleted). Unset until then, when the chat follows `profile` as Settings define it.
   */
  profileSnapshot?: AgentProfile
  /** Set on a chat made from another one ("New chat from here", Edit): its first `items` came from there. */
  branch?: ChatBranch
}

/** Where a branched chat came from, and what its first message still has to tell the agent. */
export interface ChatBranch {
  /** The chat it was made from, and that chat's name then. */
  from: ChatId
  fromName: string
  /** How many of its transcript items were copied from there (shown dimmed, the marker after them). */
  items: number
  /**
   * What its first message tells the agent, cleared once said: `exact`, the agent's own conversation was copied up to
   * there (Claude Code); `handover`, the agent reads it from a file of the context folder (`file`, its name there).
   */
  note?: { kind: 'exact' } | { kind: 'handover'; file: string }
}

/**
 * The branch of a separate copy, as chosen before the first message: a new branch from `base` (a branch name as the
 * lists show it, no "origin/"; unset = the environment's default), or an `existing` branch picked up as it is.
 */
export type CopyBranch = { base?: string } | { existing: string }

export interface SessionMeta {
  id: string
  title: string
  /** Main checkout of the project (Project.path). Sessions from before projects existed: same as cwd. */
  project: string
  /** Where the agents work: the session's worktree, or the project folder itself. */
  cwd: string
  /** Set when the session works in its own git worktree (a "separate copy"); unset = in the project folder. */
  worktree?: Worktree
  /** Its first message is not sent: nothing exists on disk yet but its staged attachments. Never in the session list, never saved. */
  draft?: {
    /** Its session will work in a separate copy. */
    separate: boolean
    /** The branch choice is offered: a git project with a commit. */
    git: boolean
    /** The separate copy's branch; unset: a new branch from the environment's default. */
    copy?: CopyBranch
  }
  /**
   * 'session': its own files live in `.renshi/sessions/<id>/` and `.context/sessions/<id>/` of its folder, so
   * several sessions can share one (`src/shared/core/session-files.ts`). Unset: sessions from before, at the top of `.renshi/` / `.context/`.
   */
  files?: 'session'
  /**
   * Its files folder still has the app's old name in its folder: it could not move or must not (main's
   * `sessions/legacy-files-folder.ts`, decided again at each launch). Unset: `.renshi`.
   */
  legacyFiles?: true
  /** The project environment the session runs against. Unset for sessions from before environments existed. */
  environment?: SessionEnvironment
  startUrl?: string
  createdAt: number
  updatedAt: number
  /**
   * The last time one of its chats was sent a message, stopped, asked the user something or failed: the sidebar's
   * order and "3h". Unlike `updatedAt` it does not move while an agent streams. Unset: use `updatedAt`.
   */
  activityAt?: number
  /** Set while the session is settled (out of the sidebar's list, in its Settled group); nothing is removed. */
  settledAt?: number
  /** Its branch's pull request as last seen (saved at each turn's end), for the automatic settle rule only. */
  pullRequest?: 'open' | 'merged' | 'closed'
  /** The branch the Changes tab compares its changes with, once the user chose one; unset: where its branch started. */
  targetBranch?: string
  /**
   * The Playwright configs in its own folder (`cwd`), which may differ from the project folder's (another branch):
   * its Test Cases and Test Results tabs and the config its tests run with. Looked for again by `Session.syncTests`.
   */
  tests?: ProjectTests
  /** The user saved a file of its folder in Files: it is no blank session, and stays where it works. */
  filesEdited?: true
  /** Findings of all its chats. */
  counts?: FindingCounts
  /** Every chat of the session, open and closed, by slot. */
  chats: ChatMeta[]
  /** The chat shown when the session is. */
  activeChat: ChatId
  /** Its browsers, in tab order (private ones are dropped on load: their storage was in memory). */
  browsers?: SessionBrowser[]
  /** Set on a session that a routine started (features/routines): the routine, its name then, the run, and the time it was for. */
  routine?: { id: string; name: string; run: string; at: number }
  /** The apps' items in its messages, sent or being written (worked out from its artifacts): apps show the sessions on an item. */
  appItems?: SessionAppItem[]
}

/** Which environment a session runs against; the name is a snapshot for display. */
export interface SessionEnvironment {
  /** A ProjectEnvironment.id. */
  id: string
  name: string
}

/** An open chat's live state. */
export interface ChatData {
  items: TranscriptItem[]
  permissions: PermissionRequest[]
  /** Ids of the artifacts that go out with its next message. */
  attached: string[]
  /** Messages waiting for the agent's turn to end, oldest first. */
  queue: QueuedMessage[]
  /** The queue stopped going out on its own (Stop, or an error): Resume sends the next. */
  queuePaused: boolean
  /** What the agent left running outside its tool calls. Live only: none after a restart. */
  background: BackgroundTask[]
}

export interface SessionData {
  meta: SessionMeta
  findings: Finding[]
  /** Everything the user captured in this session, oldest first. */
  artifacts: Attachable[]
  /** What the agent wrote in the artifacts folder, newest activity first. */
  agentArtifacts: AgentArtifact[]
  /** The user's comments on them, oldest first. */
  comments: ArtifactComment[]
  /** The user's comments on the project's files, oldest first, those on files that are not there now included. */
  fileComments: ProjectFileComment[]
  /** The open chats, by id. */
  chats: Record<ChatId, ChatData>
  /** The live state of the session's browsers (`meta.browsers`), by id; null until a browser's first page. */
  browsers: Record<BrowserId, BrowserState | null>
}

/** How a chat's agent runs; unset fields fall back to Settings. */
export interface ChatOptions {
  provider?: ProviderId
  permissionMode?: PermissionMode
  model?: string
  effort?: string
  fast?: boolean
  /** Sent as the first message right after the chat is created. */
  prompt?: string
  /** An AgentProfile id, or 'none' for no agent. Default: Settings.defaultProfile. */
  profile?: string
}

/** A chat the tabs' + opens: no first message or tickets (those are linked and written in its composer). */
export type NewChatOptions = Omit<ChatOptions, 'prompt' | 'workItems'> & {
  /** Captures saved for it ("New chat" when adding one, saved attached to no chat): attached to its next message. */
  captures?: string[]
}

/** Everything but the project falls back to Settings (new-session defaults, the project's App URL). The chat options are its first chat's. */
export interface CreateSessionOptions extends ChatOptions {
  /** A Project.path. */
  project: string
  /** A ProjectEnvironment.id of that project. Default: the project's default environment. */
  environment?: string
  title?: string
  startUrl?: string
  /** Where it works in a git project: true = a separate copy (worktree), false = the project folder. Default: the project's `worktrees`. */
  worktree?: boolean
  /** The separate copy's branch (implies `worktree: true`). Default: a new branch from the environment's default. */
  copy?: CopyBranch
  /** What the person pressed to send `prompt` (`message_sent`'s `sent_via`). */
  sentVia?: SentVia
}

/** Where a blank session works (`Api.reconfigureSession`): unset fields stay as they are. */
export interface SessionPlaceChange {
  environment?: string
  /** true = a separate copy, false = the project folder (git projects only). */
  worktree?: boolean
  /** The separate copy's branch (implies `worktree: true`); kept when only the environment changes. */
  copy?: CopyBranch
}

/** What can change on an existing chat while its agent is not running. The agent only before the first message. */
export type ChatOptionsPatch = Partial<Pick<ChatMeta, 'provider' | 'model' | 'effort' | 'fast' | 'permissionMode' | 'profile'>>
