import { resolve } from 'node:path'
import { containedPath, realTarget } from '../../../main/platform'
import { commandNamesAgentConfig, isAgentConfigPath } from '../../../shared/core/agent-config-paths'
import { APP_TOOL } from '../../../shared/core/app-servers'
import type { RoutineAllowance } from '../shared'

/**
 * What "Allow for this routine" keeps of a request, and whether a later request is that same thing. Runs go on with
 * nobody looking, so an allowance is as narrow as what the card showed: when in doubt there is none, and the agent asks.
 */

/** The names the agents give their shell and their file edits. */
const SHELLS = new Set(['Bash', 'Shell', 'shell', 'PowerShell'])
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Edit files', 'apply_patch'])
/** Their input describes the agent's changes since the last run, new each time: allowed by name, as their card says ("run the project's code"). */
const PROJECT_CODE = new Set(['mcp__qa__run_tests', 'mcp__qa__list_test_cases', 'mcp__settings__run_setup_script'])

type Args = Record<string, unknown>
const asArgs = (value: unknown): Args => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Args) : {})

/** JSON whose keys are in order, so the same input reads the same however the agent wrote it. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v
  )
}

function commandOf({ command }: Args): string | undefined {
  // Words that hold spaces are quoted: ["rm", "a b"] is not ["rm", "a", "b"].
  const words = Array.isArray(command) ? command.map((w) => (/^[^\s"]+$/.test(String(w)) ? String(w) : JSON.stringify(String(w)))).join(' ') : command
  return typeof words === 'string' && words.trim() ? words.trim() : undefined
}

/** Every file an edit names: its path, its list of changes, the files in a patch's text. None when one cannot be read. */
function editedPaths(input: unknown): string[] {
  const args = asArgs(input)
  const paths: unknown[] = [args.file_path, args.path, args.notebook_path]
  if (Array.isArray(args.changes)) paths.push(...args.changes.map((c) => asArgs(c).path ?? ''))
  for (const patch of [input, args.patch, args.input]) {
    if (typeof patch !== 'string') continue
    const named = [...patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((m) => m[1].trim())
    paths.push(...(named.length ? named : ['']))
  }
  const given = paths.filter((p) => p !== undefined)
  return given.every((p): p is string => typeof p === 'string' && !!p.trim()) ? [...new Set(given)] : []
}

function editAllowance(input: unknown, cwd: string): RoutineAllowance | undefined {
  const paths = editedPaths(input)
  if (!paths.length) return undefined
  // "~" is the home folder to some tools, never a folder of the session's.
  const inside = (path: string) => !path.startsWith('~') && containedPath(cwd, path, { real: true }) !== undefined
  const targets = paths.map((path) => (path.startsWith('~') ? path : (realTarget(resolve(cwd, path)) ?? resolve(cwd, path))))
  // An agent's own configuration is asked each time, as in any chat.
  const roots = [cwd, realTarget(cwd) ?? cwd]
  if ([...paths.map((p) => resolve(cwd, p)), ...targets].some((target) => roots.some((root) => isAgentConfigPath(target, root)))) return undefined
  return paths.every(inside) ? { tool: 'Edit' } : { tool: 'Edit', what: [...new Set(targets)].sort().join('\n') }
}

function site(url: unknown): string | undefined {
  try {
    return new URL(String(url)).host || undefined
  } catch {
    return undefined
  }
}

/** What allowing this request for good covers; undefined when it can only be allowed once. */
export function allowanceOf(toolName: string, input: unknown, cwd: string): RoutineAllowance | undefined {
  if (SHELLS.has(toolName)) {
    const what = commandOf(asArgs(input))
    return what === undefined || commandNamesAgentConfig(what) ? undefined : { tool: 'Bash', what }
  }
  if (EDITS.has(toolName)) return editAllowance(input, cwd)
  if (toolName === 'WebFetch') {
    const what = site(asArgs(input).url)
    return what === undefined ? undefined : { tool: 'WebFetch', what }
  }
  // Renshi's own tools change the browser or the settings: only the very same change. A connector's tool is allowed whole.
  if (PROJECT_CODE.has(toolName) || (toolName.startsWith('mcp__') && !APP_TOOL.test(toolName))) return { tool: toolName }
  return input === undefined ? { tool: toolName } : { tool: toolName, what: stableJson(input) }
}

export const sameAllowance = (a: RoutineAllowance, b: RoutineAllowance): boolean => a.tool === b.tool && a.what === b.what
