/**
 * What a chat's agent is given on top of CLAUDE.md / AGENTS.md (the Context tab).
 */

/** Where a session variable comes from; later sources override earlier ones. */
export type VariableSource = 'app' | 'global' | 'project' | 'environment'

/** A variable as the agent sees it. Secret values are left out. */
export interface ContextVariable {
  key: string
  description?: string
  secret: boolean
  /** Only for non-secret variables. */
  value?: string
  /** Declared without a value yet (said for secrets too). */
  empty?: true
  source: VariableSource
}

/** An app skill as written into a session. */
export interface ContextSkill {
  id: string
  name: string
  description: string
  /** How the user calls it from the composer: `/renshi:<name>` (Claude) or `$<name>` (Codex). */
  invoke: string
  /** Placeholders with no value for this project (left as `{{name}}`, and flagged to the agent). */
  missing: string[]
}

/** Something the chat's agent does not know yet: it goes with the next message. */
export interface ContextChange {
  /** "Environment URL", "Branch", "Project instructions"… */
  label: string
  /** The new value when it is short ("https://staging.shop.test"); unset for a long text. Never a secret's value. */
  detail?: string
}

/**
 * What a chat's agent knows on top of CLAUDE.md / AGENTS.md (docs/adr/0010): what it started with and what it was told
 * since, not what changed after its last message (`pending`). Before the first message: what it will start with.
 * The briefing is mirrored in the session's `.context/` folder.
 */
export interface SessionContext {
  /** Absolute path of the session's `.context` folder. */
  dir: string
  /** Its instructions (`.context/chat-<slot>.md`). */
  briefing: string
  variables: ContextVariable[]
  skills: ContextSkill[]
  /** Files in `.context`, relative to the session's cwd (e.g. `.context/notes.md`), generated ones included. */
  files: string[]
  /** The agent has its briefing: false until the chat's first message. */
  started: boolean
  /** What goes with the next message; empty before the first one. */
  pending: ContextChange[]
}
