import type { ProviderId } from './core/agents'
import type { PullRequest } from '../features/changes/shared'

/**
 * What demo mode stands in for (src/main/demo.ts, dev builds only), read from the file `RENSHI_DEMO` names: written by
 * the external screenshot kit.
 */
export interface DemoFixture {
  /** Pull requests by branch name. */
  pullRequests?: Record<string, PullRequest>
  /** Values shown in place of the real account facts, by agent and fact label ("Email", "Account", "Organization"). */
  accounts?: Partial<Record<ProviderId, Record<string, string>>>
  /** Executable paths shown in place of the real ones (Settings → Agents shows where each CLI was found). */
  paths?: Partial<Record<ProviderId, string>>
}

/** What the screenshot kit can call in the main process (`app.evaluate(() => globalThis.renshiDemo…)`). */
export interface DemoHooks {
  /** Shows a permission prompt in a chat, as if its agent asked to use `toolName`. */
  askPermission(chatId: string, toolName: string, input: unknown): boolean
  /** Opens the chat's agent browser (a Private one, driven by the chat) on `url`. */
  openBrowser(sessionId: string, chatId: string, url: string): boolean
  /** Shows the agent's glow and cursor at a point of the first page whose URL starts with `urlPrefix`. */
  showAgentCursor(urlPrefix: string, x: number, y: number): Promise<boolean>
}
