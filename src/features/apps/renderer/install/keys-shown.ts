import type { AppKeyDef, KeysDescription } from '../../shared'

/**
 * The keys a form shows, in the manifest's order: those `show` keeps (all without it), and a key its check refused, even
 * one the description hid (a mail server found from the address). With `only` (Change key's secrets alone), those of
 * `only` among them; when the description keeps none of them (a mailbox its address no longer allows), all of `only`.
 */
export function shownKeyNames(defs: AppKeyDef[], { only, show, refused }: { only?: string[]; show?: string[]; refused: string[] }): Set<string> {
  const names = defs.map((def) => def.name).filter((name) => !show || show.includes(name) || refused.includes(name))
  if (!only) return new Set(names)
  const kept = names.filter((name) => only.includes(name))
  return new Set(kept.length ? kept : defs.map((def) => def.name).filter((name) => only.includes(name)))
}

/** The description's problem blocks the form unless it is about a key the form does not ask for (`only`). */
export function blockingProblem(described: KeysDescription | null, only?: string[]): boolean {
  const problem = described?.problem
  return !!problem && (!only || only.includes(problem.key))
}
