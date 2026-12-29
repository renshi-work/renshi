/**
 * Every usage event Renshi sends to PostHog, with its properties: the one list (rules: src/main/telemetry/CLAUDE.md).
 * Main's `track` takes only these, so an unknown event, a missing property or a value outside its list fails
 * `pnpm typecheck`. `track` adds `app_version`, `build` and the OS to each. Values are fixed words, counts, flags,
 * agent and model ids, and random session and chat ids: never what the user wrote, a page, a URL, a path or a key.
 * The values are written out here, not imported from the features (which import this file): a feature's type that
 * grows a value fails typecheck at its `track` until the value is added here.
 */
import type { PermissionMode, ProviderId } from './agents'
import type { BrowserKind } from './browsers'
import type { FeedbackEntry } from './feedback'
import type { SentVia, UiEvent } from './telemetry'

/** On every event about a chat (`chatTelemetry`): the CLI it runs on, and the random ids of its session and itself. */
export interface ChatIds {
  cli: ProviderId
  session_id: string
  chat_id: string
}

/** Who caused it: a person, or Renshi for a routine's run (whoever started the run: `routine_run.by`). */
export type CausedBy = 'user' | 'routine'

/** Where an item went: the chat on screen, another one, or a new chat. */
export type CaptureTarget = 'on_screen' | 'other' | 'new'

/** How a CLI is reached (the agents feature's `ConnectionDef.kind`). */
type ConnectionKind = 'cli' | 'api-key' | 'provider'

/**
 * A chat's profile as events name it (`profileTelemetry`): `profile_id`, the profile's id that `track` replaces with a
 * hash under a key that never leaves the computer (the same profile, the same value; never which one), or `none`;
 * `profile_created_by`: one Renshi ships (a starter, edited or not) or one the user made, unset for no profile.
 */
export interface ProfileProps {
  profile_id: string
  profile_created_by?: 'renshi' | 'user'
}

/** The events main sends where they happen. */
interface MainEvents {
  // ---- messages and chats
  /** Counted by `Chat` once the message is in the transcript (a queued one when it goes out); never a retry. */
  message_sent: ChatIds & {
    by: CausedBy
    /** What the person pressed; `none` for a routine, unset when a caller named nothing (smoke). */
    sent_via?: SentVia | 'none'
    starts_session: boolean
    starts_chat: boolean
    queued: boolean
    /** "Stop and send" stopped the turn for it. */
    sent_early: boolean
    attachment_count: number
  }
  message_retried: ChatIds
  /** A new chat tab (a session's first chat: `session_created`; a branch: `chat_branched`). */
  chat_created: ChatIds & ProfileProps & { model?: string }
  chat_branched: ChatIds & { edit: boolean; exact: boolean }
  chat_profile_changed: ChatIds & ProfileProps
  agent_turn_ended: ChatIds & ProfileProps & {
    /** Whose message started it; `agent`: it began one by itself (background work ended). */
    by: CausedBy | 'agent'
    cli_version?: string
    model?: string
    effort?: string
    permissions: PermissionMode
    connection: string
    connection_kind: ConnectionKind
    outcome: 'done' | 'error' | 'interrupted'
    /** A failed one's: what its error is about (the agents feature's `TurnErrorCause`), never its words. */
    error_cause?: 'account' | 'limit' | 'service' | 'renshi' | 'unknown'
    duration_s: number
    tool_calls: number
    input_tokens?: number
    output_tokens?: number
    cache_read_tokens?: number
    cache_write_tokens?: number
    cost_usd?: number
  }
  agent_stopped: ChatIds
  /** A built-in skill's name, else `custom` / `app` / `chatgpt` / `other` (`skillTelemetry`). */
  skill_used: ChatIds & { skill: string; by: CausedBy }
  /** `tool`: `toolTelemetry`'s kind. */
  permission_answered: ChatIds & { answer: 'allow' | 'allow_chat' | 'deny'; tool: string }
  agent_connected: { cli: ProviderId; connection: string; connection_kind: ConnectionKind }
  /** The ChatGPT account's skills were read (features/skills): how many it gives, how many were downloaded anew. Counts only. */
  chatgpt_skills_read: { outcome: 'read' | 'failed'; skills: number; downloaded: number }
  tool_page_read: ChatIds & { kept: boolean }
  tool_page_call: ChatIds & { done: boolean }
  tool_page_failed: ChatIds & { reason: 'too-large' | 'too-many' | 'timeout' | 'load' | 'crashed' | 'replaced' | 'flood' | 'empty' | 'expired' | 'offline' }

  // ---- sessions and projects
  /** Once it exists; `blank`: a quick start ("Edit with the agent"). Its first chat's CLI, model and profile. */
  session_created: ChatIds & ProfileProps & { model?: string; by: CausedBy; blank?: true }
  project_added: { source: 'folder' | 'github' }
  app_opened: Record<string, never>

  // ---- work in a session
  browser_opened: { by: 'agent' | 'user'; kind: BrowserKind }
  browser_full_screen: Record<string, never>
  history_opened: { scope: 'project' | 'all' }
  bookmark_added: { by: 'user' | 'agent' }
  /**
   * A Chrome extension added to an identity (never which one: no id, name or link). `from`: the store's own button, a
   * pasted link, a folder; `asked`: an agent asked for it (`request_browser_extension`); `support`: how much works.
   */
  extension_added: { from: 'store_page' | 'store_link' | 'unpacked'; asked: boolean; agents: boolean; support: 'full' | 'partial' | 'most-missing' }
  extension_add_failed: { from: 'store_page' | 'store_link' | 'unpacked'; reason: 'network' | 'invalid' | 'refused' | 'other' }
  extension_removed: Record<string, never>
  /** "Agents can use it" turned on or off; `asked`: by answering an agent's request. */
  extension_agents_changed: { on: boolean; asked: boolean }
  /** An update that asks for more access, waiting for review (`asks`), or the review answered. */
  extension_update: { step: 'waits' | 'accepted' }
  /** The sign-in hand-off (5c–5e): the agent asked, the user took the browser, gave it back. */
  sign_in_hand_off: { step: 'asked' | 'taken' | 'given_back' }
  /** "Add as a view" (`undo`: Undo of Remove view put one back). */
  site_view_added: { undo: boolean }
  /** A browser opened from a site view. */
  site_view_opened: Record<string, never>
  /**
   * Import from Chrome started (never a host, a profile's name, a path or an email): from which Chromium browser, into a
   * new identity or one that exists, Bring over again (`again`), the parts asked and how many sites' sign-ins.
   */
  chrome_import_started: {
    browser: 'chrome' | 'brave' | 'edge' | 'arc' | 'vivaldi' | 'helium' | 'dia' | 'chromium'
    into: 'new' | 'identity'
    again: boolean
    sites: number
    bookmarks: boolean
    history: boolean
    extensions: boolean
  }
  /**
   * It ended (`outcome`; `retry`: a part tried again): what came over, counted, and what didn't, by kind: partitioned
   * sites, Google left out, the Keychain denied, Windows, extensions not from the store, parts failed.
   */
  chrome_import_ended: {
    outcome: 'done' | 'missed' | 'cancelled' | 'failed'
    retry: boolean
    sign_ins: number
    bookmarks: number
    pages: number
    extensions: number
    partitioned: number
    /** Cookies that couldn't come over: not decrypted, or refused by Electron. */
    unreadable: number
    google: boolean
    keychain_denied: boolean
    windows: boolean
    not_from_store: number
    failed_parts: number
    duration_ms: number
  }
  capture_added:
    | { kind: 'comment'; target: CaptureTarget }
    | { kind: 'screenshot'; scope: 'area' | 'visible' | 'full' | 'image'; marks: number; target: CaptureTarget }
    | { kind: 'recording'; video: boolean; target: CaptureTarget }
    /** From the page's menu or ⌃⇧Q: an image or a selection, how many pictures it holds, its text cut. */
    | { kind: 'clip'; clip: 'image' | 'selection'; pictures: number; cut: boolean; target: CaptureTarget }
  /**
   * A message went out with a clip whose browser it carries (once per clip): `given` to the chat with it, or why not:
   * the chat drives it `already`, `other_chat` drives it, it was `closed`, the chat has `no_tools` ("No profile").
   */
  clip_sent: { browser: 'given' | 'already' | 'other_chat' | 'closed' | 'no_tools' }
  artifact_created: { kind: 'document' | 'file' | 'folder' }
  artifact_comment_added: { target: CaptureTarget }
  artifact_entry_renamed: { folder: boolean }
  file_comment_added: { target: CaptureTarget }
  project_file_created: { folder: boolean }
  project_file_renamed: { folder: boolean }
  project_file_trashed: { folder: boolean }
  /** Files and folders pasted into the Files tab: how many at the top, whether a folder was among them. */
  project_files_pasted: { count: number; folders: boolean }
  /** A file or folder of the Files tab put on the system's clipboard. */
  project_files_copied: { folder: boolean }
  quote_added: { source: 'agent' | 'user' | 'tool' | 'mixed' }
  files_attached: { count: number }
  tests_run: { cases: number }
  /** An app's writing help (`write`, SDK 1.6) answered or failed: `result` is `ok` or its error code; lengths, never the text. */
  app_write: {
    cli: ProviderId | 'none'
    model: string
    kind: 'selection' | 'caret'
    preset: string
    result: string
    ms: number
    input_chars: number
    output_chars: number
  }
  report_exported: Record<string, never>

  // ---- routines
  routine_created: { by: 'user' | 'agent'; kind: 'once' | 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly'; tell: 'always' | 'finds' | 'stuck' }
  routine_deleted: Record<string, never>
  /** Once per run, when it ends or is missed; `session_id`: none for a missed one. */
  routine_run: { by: 'schedule' | 'user' | 'agent'; outcome: 'done' | 'stopped' | 'failed' | 'missed'; late: boolean; quiet: boolean; session_id?: string }

  // ---- the app, updates, feedback
  update_installed: { from: string; to?: string }
  /** `chat`: `none` or how many turns went with it. */
  feedback_sent: { entry: FeedbackEntry; screenshots: number; recording: boolean; chat: string; logs: boolean; error: boolean; email: boolean; queued: boolean }
  renshi_keys_brought_over: { outcome: 'done' | 'partial' | 'failed'; brought: number; left: number; allowed: boolean }
  renshi_old_app_removed: { removed: boolean }
}

/** The events the interface sends (`UiEvent`, checked against `UI_EVENTS` in main). */
type UiEvents = { [E in UiEvent as E['event']]: Omit<E, 'event'> }

/** Every usage event and its properties. */
export interface TelemetryEvents extends MainEvents, UiEvents {}

export type TelemetryEvent = keyof TelemetryEvents

/** An event's properties, left out when it has none. */
export type TrackArgs<E extends TelemetryEvent> = Record<string, never> extends TelemetryEvents[E] ? [properties?: TelemetryEvents[E]] : [properties: TelemetryEvents[E]]

/** An event about a chat without the ids its chat adds (`Chat`'s own hosts: the pages of tools' results). */
export type ChatEventProperties<E extends TelemetryEvent> = Omit<TelemetryEvents[E], keyof ChatIds>

/** Sends a usage event (main's `track`); what a feature's host takes to send its own. */
export type Track = <E extends TelemetryEvent>(event: E, ...properties: TrackArgs<E>) => void
