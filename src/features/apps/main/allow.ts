import type { PermissionMode } from '../../../shared/core/agents'
import type { AppSource } from '../shared'
import { allowPreview, declinedNeeds, declineNeeds, previewNeeds } from './apps'
import { RUN_PROGRAM } from './server/needs'

/**
 * check_app's one question. A preview's server.ts is the agent's code: it runs confined,
 * and what it tried beyond its folders (commands, files elsewhere, native code, local sockets) or its packages' install
 * scripts are asked of the user once, with the card `call_app_api` uses, in every mode but Full access, where it is
 * allowed as the agent's own commands are. So is a program its manifest runs (an npm package among its MCP servers), before
 * it starts. An app that only fetches, uses its database and notifies never asks.
 */

export interface AllowContext {
  permissionMode(): PermissionMode
  approve(toolName: string, details: unknown, signal: AbortSignal): Promise<boolean>
}

/** "run commands (git status)" → "run commands". */
const kindOf = (need: string) => need.replace(/ \(.*\)$/, '')

/**
 * Asks the user, when the preview needs more than its confinement and was not allowed it yet. Lines for the agent's
 * report; `allowed` when its server.ts now runs with all of Node (the caller builds and renders it again).
 */
export async function askToAllow(
  ctx: AllowContext,
  source: Extract<AppSource, { kind: 'artifact' }>,
  app: string,
  signal: AbortSignal
): Promise<{ lines: string[]; allowed: boolean }> {
  const needs = await previewNeeds(source)
  if (!needs.length) return { lines: [], allowed: false }
  const said = needs.join('; ')
  const program = needs.some((need) => kindOf(need) === RUN_PROGRAM)
  const its = program ? 'it' : 'its server.ts'
  const Its = program ? 'It' : 'Its server.ts'
  if (ctx.permissionMode() === 'bypass') {
    await allowPreview(source)
    return { lines: [`${Its} needed to ${said}: in Full access it now runs with all of Node, and keeps that when installed.`], allowed: true }
  }
  const refused = `Its server.ts runs confined: the user did not let ${program ? 'the app' : 'it'} ${said}, so ${program ? 'its package servers do not start and such calls' : 'those calls'} fail (ERR_ACCESS_DENIED). Do without them, or tell the user why the app needs them; Renshi does not ask again for this app.`
  // Kept with the preview (its settings), not in memory: a restart does not ask again, and Install stays confined.
  const before = declinedNeeds(source)
  if (needs.every((need) => before.includes(kindOf(need)))) return { lines: [refused], allowed: false }
  const card = program
    ? { change: `Let “${app}” run a program on this computer`, detail: `It needs to ${said}. A program can read and change what you can, and the app's own code then runs with all of Node.` }
    : { change: `Let “${app}” run with all of Node`, detail: `Its server.ts needs to ${said}.` }
  const allowed = await ctx.approve('mcp__qa__check_app', card, signal)
  if (!allowed) {
    declineNeeds(source, [...new Set([...before, ...needs.map(kindOf)])])
    return { lines: [refused], allowed: false }
  }
  await allowPreview(source)
  return { lines: [`The user let ${its} ${said}: it now runs with all of Node, and keeps that when installed.`], allowed: true }
}
