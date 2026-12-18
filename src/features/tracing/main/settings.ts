import { isNoProject } from '../../../shared/core/no-project'
import { isHeaderName, isTracingTool, webAddress, type TracingDestination, type TracingSettings, type TracingSettingsPart, type TracingToolId } from '../shared'

/** The `tracing.*` settings actions' rules, dispatched by core's `applySettingsAction` (shared/types.ts). */

/** Send traces, the tool, contents, All / Selected projects. */
export function tracingSet(settings: TracingSettingsPart, patch: Partial<Pick<TracingSettings, 'enabled' | 'tool' | 'includeContents' | 'scope'>>): Partial<TracingSettingsPart> {
  const next = { ...settings.tracing }
  if (patch.enabled !== undefined) next.enabled = patch.enabled === true
  if (patch.includeContents !== undefined) next.includeContents = patch.includeContents === true
  if (patch.tool !== undefined) {
    if (!isTracingTool(patch.tool)) throw new Error(`Unknown tracing tool "${String(patch.tool)}".`)
    next.tool = patch.tool
  }
  if (patch.scope !== undefined) {
    if (patch.scope !== 'all' && patch.scope !== 'selected') throw new Error('Projects are "all" or "selected".')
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

/** A project's own switch (Selected projects). */
export function tracingProject(settings: TracingSettingsPart, project: string, traced: boolean): Partial<TracingSettingsPart> {
  if (isNoProject(project)) throw new Error('No project follows All projects.')
  if (!project) throw new Error('Which project?')
  return { projects: { ...settings.projects, [project]: { ...settings.projects[project], traced: traced || undefined } } }
}
