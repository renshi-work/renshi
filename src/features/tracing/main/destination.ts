import { destinationUrl, headerField, secretId, tracingMissing, type TracingSettings } from '../shared'

/** Where a tool's traces go: its address, and its sign-in headers read from the keychain on each send. */
export interface Destination {
  url: string
  headers(): Record<string, string>
}

/**
 * The tool picked's destination, or undefined while it lacks something (`tracingMissing`). The headers are each
 * vendor's documented ones (features/tracing/CLAUDE.md); a key is read when a batch leaves, so a new one needs no restart.
 */
export function tracingDestinationOf(tracing: TracingSettings, secret: (id: string) => string | undefined): Destination | undefined {
  const tool = tracing.tool
  const saved = tracing.tools[tool]
  if (tracingMissing(tool, saved, (id) => !!secret(id))) return undefined
  const url = destinationUrl(tool, saved)
  const key = (field: string) => secret(secretId(tool, field))
  const project = saved?.project?.trim()
  const headers = (): Record<string, string> => {
    switch (tool) {
      case 'langfuse':
        // Without the ingestion version, Langfuse may take up to 10 minutes to show a trace.
        return { Authorization: `Bearer ${key('secretKey') ?? ''}`, 'langfuse-project-id': project ?? '', 'x-langfuse-ingestion-version': '4' }
      case 'langsmith':
        return { 'x-api-key': key('apiKey') ?? '', ...(project ? { 'Langsmith-Project': project } : {}) }
      case 'phoenix': {
        const apiKey = key('apiKey')
        return apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
      }
      case 'other': {
        const out: Record<string, string> = {}
        for (const name of saved?.headers ?? []) {
          const value = key(headerField(name))
          if (value) out[name] = value
        }
        return out
      }
    }
  }
  return { url, headers }
}

/** Every key the tool picked sends (masked in the spans it sends). */
export function tracingKeys(tracing: TracingSettings, secret: (id: string) => string | undefined, ids: string[]): string[] {
  return ids.filter((id) => id.startsWith(`${tracing.tool}:`)).flatMap((id) => secret(id) ?? [])
}
