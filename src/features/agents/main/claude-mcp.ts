import type { McpServerStatus, Query } from '@anthropic-ai/claude-agent-sdk'
import { configSecrets, type ReportedServer } from './runner'

/** While a server is connecting its state is asked again this often, for this long at most. */
export const CLAUDE_POLL_MS = 2_000
export const CLAUDE_SETTLE_MS = 30_000

/** How long Claude Code may take to ask a server for its sign-in page. */
const SIGN_IN_MS = 15_000

/** Where Claude Code says a server comes from (`source`, else `scope`). */
const FROM: Record<string, ReportedServer['from']> = {
  user: 'user',
  local: 'user',
  project: 'project',
  plugin: 'plugin',
  managed: 'organization',
  enterprise: 'organization',
  claudeai: 'claude.ai'
}

const STATUS: Record<Exclude<McpServerStatus['status'], 'pending'>, ReportedServer['status']> = {
  connected: 'connected',
  failed: 'failed',
  'needs-auth': 'needs-sign-in',
  disabled: 'off'
}

/** Claude Code's `mcpServerStatus()` in Renshi's shape. `waiting`: it is asked again, so a pending server reads as connecting. */
export function claudeReported(statuses: McpServerStatus[], waiting: boolean): ReportedServer[] {
  return statuses.map((s) => {
    const config = s.config as { type?: string; url?: unknown; command?: unknown; args?: unknown; env?: unknown; headers?: unknown } | undefined
    const secrets = configSecrets(config)
    const url = typeof config?.url === 'string' ? config.url : undefined
    const command = typeof config?.command === 'string' ? config.command : undefined
    return {
      name: s.name,
      status: s.status === 'pending' ? (waiting ? 'connecting' : 'unknown') : (STATUS[s.status] ?? 'unknown'),
      ...(s.status === 'connected' && s.tools && { tools: s.tools.length }),
      ...(s.error && { error: s.error }),
      from: config?.type === 'claudeai-proxy' ? 'claude.ai' : (FROM[s.source ?? s.scope ?? ''] ?? 'agent'),
      ...(url && { url }),
      ...(command && { command }),
      ...(secrets.length && { secrets })
    }
  })
}

/**
 * The page where the user signs in to one of a running Claude Code's servers: the process listens for the answer and
 * connects the server itself. `mcpAuthenticate` is missing from the SDK's types (claude-mcp.test.ts fails if an update
 * drops it): this is the only place that calls it.
 */
export async function claudeSignInUrl(q: Query, name: string): Promise<string> {
  const sdk = q as unknown as { mcpAuthenticate?: (name: string) => Promise<{ authUrl?: unknown } | undefined> }
  if (typeof sdk.mcpAuthenticate !== 'function') throw new Error('This version of Claude Code cannot start the sign-in from Renshi.')
  let timer: NodeJS.Timeout | undefined
  try {
    const answer = await Promise.race([
      sdk.mcpAuthenticate(name),
      new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('The server did not answer.')), SIGN_IN_MS)))
    ])
    if (typeof answer?.authUrl !== 'string' || !answer.authUrl) throw new Error('The server gave no sign-in page.')
    return answer.authUrl
  } finally {
    clearTimeout(timer)
  }
}
