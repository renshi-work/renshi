/**
 * Profiles: what a chat's agent is for. Every profile gets all of the app's tools (`hasAppTools`); only "No profile" gets none.
 */

/** A suggestion shown in an empty chat; a click puts its prompt in the composer. */
export interface QuickPrompt {
  label: string
  prompt: string
}

/**
 * What a chat's agent is for (Settings → Profiles; `profile` in code): its base instructions, placeholder and suggestions.
 * A profile never restricts the app's tools (a `tools` field in an older settings file or chat snapshot is ignored).
 * All of them are the user's (a new install starts with STARTER_PROFILES in shared/profiles.ts); a chat may also run without one.
 */
export interface AgentProfile {
  /** 'builtin:qa' / 'builtin:general' for the starter agents, else a random id. Never 'none'. */
  id: string
  name: string
  /** One line shown in the pickers. */
  description?: string
  /** Markdown at the top of the agent's briefing: its role, job and approach. */
  instructions: string
  /** The empty composer's placeholder. */
  placeholder?: string
  /** Suggestions in an empty chat. */
  quickPrompts?: QuickPrompt[]
}
