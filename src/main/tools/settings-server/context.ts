import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import type { AgentQuestion } from '../../../shared/core/agents'
import type { SetupRun } from '../../projects/worktrees'

/** What the `settings` server's tools need from the chat whose agent calls them (narrowed from mcp.ts's ChatToolContext). */
export interface SettingsToolsContext {
  /** The chat's session: its project, environment and folder. */
  readonly session: SessionMeta
  /** The chat: its permission mode (project changes are not asked in Full access). */
  readonly chat: Pick<ChatMeta, 'permissionMode'>
  /** Aborted when the agent's call is. */
  readonly signal: AbortSignal
  /** Asks the user before a change; false when they deny. */
  approve(toolName: string, details: unknown): Promise<boolean>
  /** Opens `url` in the chat's current browser when it shows nothing yet (an environment URL the agent just set). */
  navigateIfBlank(url: string): void
  /**
   * Runs the saved setup script in the session's worktree as a new session does (or waits for the run in progress), up
   * to `timeoutMs`. `beforeStart` runs before a new run starts (not before waiting on one) and throws to refuse it.
   */
  runSetupScript(timeoutMs: number, beforeStart?: (script: string) => Promise<void>): Promise<SetupRun | { script: string; running: true }>
  /** Before the project's code runs: asked once after an agent changed files in the folder (`Chat.approveProjectCode`); false when they deny. */
  approveProjectCode(toolName: string, details: unknown): Promise<boolean>
}

/** What `ask_user` needs: the composer's question card, bound to the call. */
export interface AskToolContext {
  askQuestions(questions: AgentQuestion[]): Promise<string[][] | null>
}
