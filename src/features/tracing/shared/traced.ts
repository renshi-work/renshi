import { isNoProject } from '../../../shared/core/no-project'
import type { TracingSettingsPart } from './types'

/**
 * Whether a chat of `project` (a path, or No project) sends its turns: Send traces on, the tool set up (`configured`,
 * main's `TracingState`), and All projects, or Selected projects with this one switched on. No project counts only
 * under All projects. Decided when a turn starts; the "Traced" mark shows the same answer.
 */
export function isTraced(settings: TracingSettingsPart, project: string, configured: boolean): boolean {
  const { tracing } = settings
  if (!tracing.enabled || !configured) return false
  if (tracing.scope === 'all') return true
  return !isNoProject(project) && settings.projects[project]?.traced === true
}
