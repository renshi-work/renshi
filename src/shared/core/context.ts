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

/**
 * What a session's agent is given on top of CLAUDE.md / AGENTS.md, as of now: the next agent
 * start uses exactly this. Mirrored in the session's `.context/` folder.
 */
export interface SessionContext {
  /** Absolute path of the session's `.context` folder. */
  dir: string
  /** The instructions appended to the agent's system prompt (`.context/chat-<slot>.md`). */
  briefing: string
  variables: ContextVariable[]
  skills: ContextSkill[]
  /** Files in `.context`, relative to the session's cwd (e.g. `.context/notes.md`), generated ones included. */
  files: string[]
}
