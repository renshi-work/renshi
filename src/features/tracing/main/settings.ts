import { isNoProject } from '../../../shared/core/no-project'
import { withAll, withProject, type ProjectScope } from '../../../shared/core/project-scope'
import { isHeaderName, isTracingTool, webAddress, type TracingDestination, type TracingSettings, type TracingSettingsPart, type TracingToolId } from '../shared'

/** The `tracing.*` settings actions' rules, dispatched by core's `applySettingsAction` (shared/types.ts). */

/** Tracing's projects as the shared rule sees them: the scope, and the projects switched on. */
const scopeOf = (settings: TracingSettingsPart): ProjectScope => ({
  all: settings.tracing.scope === 'all',
  projects: Object.entries(settings.projects)
    .filter(([, p]) => p.traced === true)
    .map(([path]) => path)
})

/** A scope back into tracing's storage: `tracing.scope`, and `traced` on each project switched on (off unset). */
function fromScope(settings: TracingSettingsPart, scope: ProjectScope, tracing = settings.tracing): Partial<TracingSettingsPart> {
  const projects = { ...settings.projects }
  const on = new Set(scope.projects)
  for (const path of new Set([...Object.keys(projects), ...on])) {
    if (on.has(path) === (projects[path]?.traced === true)) continue
    projects[path] = { ...projects[path], traced: on.has(path) || undefined }
  }
  return { tracing: { ...tracing, scope: scope.all ? 'all' : 'selected' }, projects }
}

/**
 * Send traces, the tool, contents, All / Selected projects. Selected with no project switched on selects every one of
 * `current` (the projects there are), so the choice changes nothing at first.
 */
export function tracingSet(
  settings: TracingSettingsPart,
  patch: Partial<Pick<TracingSettings, 'enabled' | 'tool' | 'includeContents' | 'scope'>>,
  current: string[] = []
): Partial<TracingSettingsPart> {
  const next = { ...settings.tracing }
  if (patch.enabled !== undefined) next.enabled = patch.enabled === true
  if (patch.includeContents !== undefined) next.includeContents = patch.includeContents === true
  if (patch.tool !== undefined) {
    if (!isTracingTool(patch.tool)) throw new Error(`Unknown tracing tool "${String(patch.tool)}".`)
    next.tool = patch.tool
  }
  if (patch.scope !== undefined) {
    if (patch.scope !== 'all' && patch.scope !== 'selected') throw new Error('Projects are "all" or "selected".')
    if (patch.scope === 'selected' && settings.tracing.scope === 'all') return fromScope(settings, withAll(scopeOf(settings), false, current), next)
    next.scope = patch.scope
  }
  return { tracing: next }
}

/** One tool's address, project or header names; the others' stay. An address must be http(s). */
export function tracingDestination(settings: TracingSettingsPart, tool: TracingToolId, destination: TracingDestination): Partial<TracingSettingsPart> {
  if (!isTracingTool(tool)) throw new Error(`Unknown tracing tool "${String(tool)}".`)
  const before = settings.tracing.tools[tool] ?? {}
  const next: TracingDestination = { ...before }
  if (destination.url !== undefined) {
    const url = destination.url.trim()
    if (url && !webAddress(url)) throw new Error('Not a web address.')
    if (url) next.url = url
    else delete next.url
  }
  if (destination.project !== undefined) {
    const project = destination.project.trim()
    if (project) next.project = project
    else delete next.project
  }
  if (destination.headers !== undefined) {
    const names = destination.headers.map((h) => h.trim()).filter(Boolean)
    const bad = names.find((h) => !isHeaderName(h))
    if (bad) throw new Error(`"${bad}" is not a header name.`)
    if (new Set(names.map((h) => h.toLowerCase())).size !== names.length) throw new Error('Each header is named once.')
    next.headers = names
  }
  return { tracing: { ...settings.tracing, tools: { ...settings.tracing.tools, [tool]: next } } }
}

/** A project's own switch, live under All projects too: off there goes to Selected with every other one of `current`. */
export function tracingProject(settings: TracingSettingsPart, project: string, traced: boolean, current: string[] = []): Partial<TracingSettingsPart> {
  if (isNoProject(project)) throw new Error('No project follows All projects.')
  if (!project) throw new Error('Which project?')
  if (settings.tracing.scope === 'all') return traced ? {} : fromScope(settings, withProject(scopeOf(settings), project, false, current))
  return { projects: { ...settings.projects, [project]: { ...settings.projects[project], traced: traced || undefined } } }
}
