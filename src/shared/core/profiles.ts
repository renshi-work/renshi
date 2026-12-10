/**
 * Profiles: what a chat's agent is for, and which of the app's tools it gets.
 */

/** Which of the app's own tools a profile gives the agent. The user's own MCP servers and connectors are always there. */
export interface ProfileTools {
  /** The embedded browser and Playwright MCP, captures, downloads (list_downloads / wait_for_download), HTTP sign-in. */
  browser: boolean
  /** record_check / report_bug: the findings and the exported report. */
  results: boolean
  /** create_artifact, set_artifact_title, list_artifact_comments, reply_to_comment. */
  artifacts: boolean
}

/** A suggestion shown in an empty chat; a click puts its prompt in the composer. */
export interface QuickPrompt {
  label: string
  prompt: string
}

/**
 * What a chat's agent is for (Settings → Profiles; `profile` in code): its base instructions and which of the app's tools it gets.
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
  tools: ProfileTools
  /** The empty composer's placeholder. */
  placeholder?: string
  /** Suggestions in an empty chat. */
  quickPrompts?: QuickPrompt[]
}
