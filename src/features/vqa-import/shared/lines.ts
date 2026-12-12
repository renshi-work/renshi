import type { LeftKey } from './types'

/** "1 key", "3 keys". */
export const keysCount = (n: number) => `${n} ${n === 1 ? 'key' : 'keys'}`

/** The keys still to enter: "Linear's key to enter again" for one, "3 keys to enter again" for more. */
export function leftLine(left: LeftKey[]): string {
  if (left.length === 1) return `${left[0].name}'s key to enter again`
  return `${keysCount(left.length)} to enter again`
}

/** "Claude Code", "Claude Code and Linear", "Claude Code, Codex and Linear", "Claude Code, Codex and 3 more". */
function names(left: LeftKey[]): string {
  const all = [...new Set(left.map((key) => key.name))]
  const shown = all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} more`] : all
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/**
 * The keys vQA saved that Renshi can copy (macOS), in words a non-developer reads: what they are, whose, where they are.
 * "Your Claude Code API key is saved in vQA. Copy it to Renshi to keep using it." for one; "Your API keys for Claude
 * Code, Codex and Linear are saved in vQA. Copy them to Renshi to keep using them." for more.
 */
export function bringOverLine(left: LeftKey[]): string {
  if (left.length === 1) return `Your ${left[0].name} API key is saved in vQA. Copy it to Renshi to keep using it.`
  return `Your API keys for ${names(left)} are saved in vQA. Copy them to Renshi to keep using them.`
}
