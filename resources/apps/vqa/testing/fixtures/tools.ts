import type { AgentAnswer } from '@renshi/app-sdk'

/** What the agent reads of a tool's result. */
export async function said<Result>(def: { forAgent?: (result: Result) => AgentAnswer | Promise<AgentAnswer> }, result: Result): Promise<AgentAnswer> {
  if (!def.forAgent) throw new Error('This tool has no forAgent.')
  return def.forAgent(result)
}
