import type { AppKeyDef, KeysDescription } from '../../shared'

/**
 * The keys a form shows, in the manifest's order. With `only` (Change key's secret alone), those alone, whatever the
 * app's `describeKeys` hides: it still gives their label, link, steps and line. Otherwise those `show` keeps (all
 * without it), and a key its check refused, even one the description hid (a mail server found from the address).
 */
export function shownKeyNames(defs: AppKeyDef[], { only, show, refused }: { only?: string[]; show?: string[]; refused: string[] }): Set<string> {
  const names = defs.map((def) => def.name)
  if (only) return new Set(names.filter((name) => only.includes(name)))
  return new Set(names.filter((name) => !show || show.includes(name) || refused.includes(name)))
}

/** The description's problem blocks the form unless it is about a key the form does not ask for (`only`). */
export function blockingProblem(described: KeysDescription | null, only?: string[]): boolean {
  const problem = described?.problem
  return !!problem && (!only || only.includes(problem.key))
}
