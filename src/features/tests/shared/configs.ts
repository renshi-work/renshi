import type { ProjectTests } from './types'

/**
 * The Playwright configs a project's config choice offers (Project settings): its folder's and its sessions' own (a
 * session's branch may have one the project folder lacks), each once, shallowest first.
 */
export function projectConfigs(project: ProjectTests | undefined, sessions: ReadonlyArray<{ tests?: ProjectTests }>): string[] {
  const all = new Set([...(project?.configs ?? []), ...sessions.flatMap((s) => s.tests?.configs ?? [])])
  const depth = (path: string) => path.split(/[\\/]/).length
  return [...all].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))
}
