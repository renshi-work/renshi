import { forkSession } from '@anthropic-ai/claude-agent-sdk'
import type { ProviderId } from '../../../shared/core/agents'

/** A conversation to copy for a branched chat: the agent's own id of it, and of its last message to keep. */
export interface ForkRequest {
  /** `ChatMeta.providerSessionId`. */
  conversation: string
  /** The `turn-end`'s `agentRef`: the copy stops after it. */
  upTo: string
  /** The folder the agent works in (Claude Code keeps its conversations by project folder). */
  cwd: string
}

/**
 * Copies the agent's own conversation up to a message, for a branched chat: the new conversation's id, which its first
 * message resumes. Undefined for an agent that cannot (`EXACT_BRANCH`): the chat gets the hand-over instead. Throws
 * when the copy fails (the caller falls back to the hand-over too).
 */
export async function forkConversation(provider: ProviderId, request: ForkRequest): Promise<string | undefined> {
  switch (provider) {
    case 'claude':
      return (await forkSession(request.conversation, { dir: request.cwd, upToMessageId: request.upTo })).sessionId
    case 'codex':
    case 'copilot':
    case 'deepseek':
      return undefined
  }
}
