/**
 * The agents a chat runs on: which one, how freely, and what it reports (usage, commands).
 */

export type ProviderId = 'claude' | 'codex' | 'copilot' | 'deepseek'

/** What an app's own tool gave the person alone (`AgentAnswer.files`, `open`): whole paths, checked to be the app's files. */
export interface ForPerson {
  files?: { path: string; name?: string }[]
  /** A page of the app, in the session: its button's label and the page's path. */
  open?: { label: string; path: string }
}

/** On the chat's row of an agent's call of an app's own tool: what it gave the person, and whose it is (a holder). */
export interface AppToolRow extends ForPerson {
  holder: string
}

/** Command-line tools the app runs and whose executable can be overridden in Settings. */
export type ToolId = ProviderId | 'git'

/** How much the agent may do in the project folder without asking. `auto`: Claude Code's classifier decides (AUTO_MODE). */
export type PermissionMode = 'ask' | 'acceptEdits' | 'auto' | 'bypass'

/** Tokens and cost of a turn as the agent reports them (usage events). */
export interface TurnUsage {
  /** Every input token, cache reads and writes included. */
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** Estimated US dollars (Claude Code only; not what a subscription bills). */
  costUsd?: number
}

/** Tokens in the conversation's context window, as the agent last reported them. */
export interface ContextUsage {
  /** Tokens the conversation takes up (input incl. cached + output of the last call). */
  used: number
  /** The model's context window. */
  window: number
}

/** A slash command or skill the agent can be asked to run from the composer. */
export interface AgentCommand {
  /** Without the leading "/" or "$", e.g. "review" or "my-plugin:deploy". */
  name: string
  description?: string
  /** Hint for the arguments, e.g. "<pr-number>". */
  argumentHint?: string
  kind: 'command' | 'skill'
  /** Where it comes from: the agent itself, the user's own folder, the project, a plugin, or something the agent reported (MCP prompts…). */
  source: 'builtin' | 'user' | 'project' | 'plugin' | 'other'
  /** The app that brings the skill, and its logo (a data URL). */
  app?: { name: string; icon?: string }
  /** Text put in the composer to call it, e.g. "/review " (Claude) or "$imagegen " (Codex). */
  insert: string
}

/** One question the agent asks the user (Claude Code's AskUserQuestion, Copilot's ask_user, Renshi's ask_user for Codex and DeepSeek). */
export interface AgentQuestion {
  question: string
  /** A short label (at most 12 characters), used as the step's name when there are several. */
  header?: string
  options: Array<{ label: string; description?: string }>
  multiSelect?: boolean
  /** The user may type an answer of their own ("Something else"). Default true. */
  freeform?: boolean
}

/** Work the agent left running outside a tool call: a background shell, a background subagent. */
export interface BackgroundTask {
  id: string
  kind: 'shell' | 'agent' | 'other'
  description: string
  /** When Renshi first saw it. */
  startedAt: number
  /** The call that started it, when known. */
  toolUseId?: string
}

/**
 * An image a tool returned, as its row keeps it: its file in the session's `tool-images` folder and its size in pixels,
 * or why it was not kept. Never its data: rows go to the window, the transcript's file and Send feedback.
 */
export type ToolImage =
  | { file: string; width: number; height: number }
  | {
      /** Over the limits of one image, over the session's, not an image Renshi shows, or refused by the disk. */
      lost: 'too-large' | 'too-many-pixels' | 'session-full' | 'unknown-type' | 'unsaved'
      bytes: number
    }

/**
 * A call whose server ships a page for its result: the server, as the chat's agent names it, and the tool's own title
 * when its server gives one (an app's own tool: "Draft replies"), which names its tab.
 */
export interface ToolPage {
  server: string
  title?: string
}

/** A transcript item the agent's runner writes: its words, a tool call, a notice (core/transcript's `TranscriptItem` adds the user's messages and turn ends). */
export type AgentItem =
  | { id: string; kind: 'assistant'; text: string; ts: number; streaming?: boolean }
  | {
      id: string
      kind: 'tool'
      name: string
      input: unknown
      status: 'running' | 'done' | 'error'
      output?: string
      /** The images it returned (`output` is its text only). In a chat from before they were kept, `output` says "[image]". */
      images?: ToolImage[]
      /** Its MCP server ships a page for its result (features/interactive-results): kept beside the chat, not here. */
      page?: ToolPage
      ts: number
      /** Cut off by Stop: shown as unfinished, not counted as a failure. */
      stopped?: true
      /** A call a subagent made: the id of the call that started that subagent (its row shows it, the turn's timeline does not). */
      parent?: string
      /** A shell command or subagent left running in the background when its call returned. */
      background?: true
      /** A call of an app's own tool: the files it shows the person and the page its button opens (`AgentAnswer`). Set by main. */
      app?: AppToolRow
    }
  | {
      id: string
      kind: 'notice'
      level: 'info' | 'error'
      text: string
      ts: number
      /** A quiet line under an error's text (the agent is newer than the version Renshi was tested with). */
      note?: string
      /** "Set: NAME, …": the user entered variables the agent asked for and it carries on, without a message. Opens a turn. */
      resumed?: true
      /** "Updated for the agent: …": what the user's settings changed, told with this turn's message (docs/adr/0010). Never in the fold. */
      told?: true
    }
