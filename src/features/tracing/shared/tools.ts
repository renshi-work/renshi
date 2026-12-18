import type { TracingDestination, TracingSettings, TracingToolId } from './types'

/** One field of a tool's connection: a plain one saved in settings (`project`), or a key saved in the keychain. */
export interface TracingToolField {
  kind: 'project' | 'secret'
  /** The keychain field of a secret (`secretId(tool, id)`); `project` for the plain one. */
  id: string
  label: string
  optional?: boolean
  placeholder: string
}

export interface TracingTool {
  id: TracingToolId
  name: string
  /** A line under its name in the menu. */
  note?: string
  /** Filled in when the tool is picked; empty for Other. */
  defaultUrl: string
  /** After the address, in the page's order. */
  fields: TracingToolField[]
  /** Headers named by the user, values in the keychain (Other). */
  headers?: true
  /** "Open ‹tool›" leads to its site, worked out from the address. */
  site: boolean
}

/** The tools of Settings → Tracing, in the menu's order. Auth and addresses: features/tracing/CLAUDE.md. */
export const TRACING_TOOLS: Record<TracingToolId, TracingTool> = {
  langfuse: {
    id: 'langfuse',
    name: 'Langfuse',
    defaultUrl: 'https://cloud.langfuse.com/api/public/otel/v1/traces',
    fields: [
      { kind: 'project', id: 'project', label: 'Project ID', placeholder: '' },
      { kind: 'secret', id: 'secretKey', label: 'Secret key', placeholder: 'sk-lf-…' }
    ],
    site: true
  },
  langsmith: {
    id: 'langsmith',
    name: 'LangSmith',
    defaultUrl: 'https://api.smith.langchain.com/otel/v1/traces',
    fields: [
      { kind: 'secret', id: 'apiKey', label: 'API key', placeholder: 'lsv2_…' },
      { kind: 'project', id: 'project', label: 'Project', optional: true, placeholder: 'default' }
    ],
    site: true
  },
  phoenix: {
    id: 'phoenix',
    name: 'Phoenix',
    defaultUrl: 'http://localhost:6006/v1/traces',
    fields: [{ kind: 'secret', id: 'apiKey', label: 'API key', optional: true, placeholder: '' }],
    site: true
  },
  other: {
    id: 'other',
    name: 'Other (OpenTelemetry)',
    note: 'Braintrust, W&B Weave, PostHog, Arize…',
    defaultUrl: '',
    fields: [],
    headers: true,
    site: false
  }
}

export const TRACING_TOOL_IDS = Object.keys(TRACING_TOOLS) as TracingToolId[]

export const isTracingTool = (id: unknown): id is TracingToolId => typeof id === 'string' && Object.hasOwn(TRACING_TOOLS, id)

/** The keychain id of a tool's key or header value. */
export const secretId = (tool: TracingToolId, field: string) => `${tool}:${field}`

/** An Other header's keychain field. */
export const headerField = (name: string) => `header:${name}`

/** An http(s) address, or undefined. */
export function webAddress(url: string | undefined): URL | undefined {
  if (!url) return undefined
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : undefined
  } catch {
    return undefined
  }
}

/** A header name HTTP accepts (RFC 9110 token). */
export const isHeaderName = (name: string) => /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)

/** The address traces go to: the one saved, else the tool's default. */
export const destinationUrl = (tool: TracingToolId, destination: TracingDestination | undefined) => destination?.url?.trim() || TRACING_TOOLS[tool].defaultUrl

/** What the tool still needs before anything can be sent, the first missing thing; null when it has it all. */
export function tracingMissing(tool: TracingToolId, destination: TracingDestination | undefined, hasSecret: (id: string) => boolean): 'url' | 'project' | 'key' | null {
  if (!webAddress(destinationUrl(tool, destination))) return 'url'
  for (const field of TRACING_TOOLS[tool].fields) {
    if (field.optional) continue
    if (field.kind === 'project' && !destination?.project?.trim()) return 'project'
    if (field.kind === 'secret' && !hasSecret(secretId(tool, field.id))) return 'key'
  }
  return null
}

/** The tool's site for "Open ‹tool›": the address's origin, LangSmith's `api.` dropped. Undefined for Other or a bad address. */
export function tracingSite(tool: TracingToolId, url: string): string | undefined {
  const address = TRACING_TOOLS[tool].site ? webAddress(url) : undefined
  if (!address) return undefined
  if (tool === 'langsmith') address.hostname = address.hostname.replace(/(^|\.)api\./, '$1')
  return address.origin
}

export const DEFAULT_TRACING: TracingSettings = { enabled: false, tool: 'langfuse', tools: {}, includeContents: true, scope: 'all' }

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** `Settings.tracing` as read from settings.json: anything it does not know falls back to the default. */
export function normalizeTracing(stored: unknown): TracingSettings {
  const saved = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {}
  const tools: TracingSettings['tools'] = {}
  const savedTools = saved.tools && typeof saved.tools === 'object' ? (saved.tools as Record<string, unknown>) : {}
  for (const id of TRACING_TOOL_IDS) {
    const d = savedTools[id]
    if (!d || typeof d !== 'object') continue
    const { url, project, headers } = d as Record<string, unknown>
    const names = Array.isArray(headers) ? headers.filter((h): h is string => typeof h === 'string' && isHeaderName(h)) : undefined
    tools[id] = {
      ...(text(url) !== undefined && { url: text(url) }),
      ...(text(project) !== undefined && { project: text(project) }),
      ...(names && { headers: names })
    }
  }
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULT_TRACING.enabled,
    tool: isTracingTool(saved.tool) ? saved.tool : DEFAULT_TRACING.tool,
    tools,
    includeContents: typeof saved.includeContents === 'boolean' ? saved.includeContents : DEFAULT_TRACING.includeContents,
    scope: saved.scope === 'all' || saved.scope === 'selected' ? saved.scope : DEFAULT_TRACING.scope
  }
}
