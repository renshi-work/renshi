import { resourceFromAttributes, type Resource } from '@opentelemetry/resources'
import type { SpanExporter } from '@opentelemetry/sdk-trace'
import {
  TRACING_TOOLS,
  destinationUrl,
  headerField,
  isHeaderName,
  isTracingTool,
  secretId,
  tracingMissing,
  type TracingResult,
  type TracingSettingsPart,
  type TracingState,
  type TracingToolId
} from '../shared'
import { tracingDestinationOf, type Destination } from './destination'
import { exportNow, tracingExporter, type ExportOutcome } from './exporter'
import { testTraceSpans } from './test-trace'

/** The keychain store of the tracing tools' keys (`secretStore('tracing-secrets.json')` in core). */
export interface TracingSecrets {
  get(id: string): string | undefined
  has(id: string): boolean
  ids(): string[]
  /** Throws a readable message when the keychain refuses it (no keyring). */
  set(id: string, value: string | null): void
  onChange(listener: () => void): () => void
}

/** What tracing needs from the app; core gives the real one (`src/main/index.ts`), tests a fake. */
export interface TracingHost {
  settings(): TracingSettingsPart
  onSettingsChange(listener: (settings: TracingSettingsPart) => void): unknown
  secrets: TracingSecrets
  appVersion: string
  /** The state changed (the contract's `changed` event). */
  changed(state: TracingState): void
  now?(): number
  /** The exporter to a destination (tests shorten its time-out). */
  exporter?(destination: Destination, record: (outcome: ExportOutcome) => void): SpanExporter
}

export interface Tracing {
  state(): TracingState
  /** A tool's key or Other's header value, in the keychain (null forgets it). */
  setSecret(tool: TracingToolId, field: string, value: string | null): void
  /** "Send a test trace": a made-up turn straight to the tool, with the saved fields, the switch on or off. */
  sendTest(): Promise<TracingResult>
}

/** The tool and address the status is about: a status of another tool or address is not shown. */
const destinationKey = (settings: TracingSettingsPart) => `${settings.tracing.tool} ${destinationUrl(settings.tracing.tool, settings.tracing.tools[settings.tracing.tool])}`

/** Main's tracing: the tool's state, its keys, the test trace (features/tracing/CLAUDE.md). */
export function createTracing(host: TracingHost): Tracing {
  const now = () => host.now?.() ?? Date.now()
  const resource: Resource = resourceFromAttributes({ 'service.name': 'renshi', 'service.version': host.appVersion })
  let status: TracingResult | undefined
  let testing = false
  let key = destinationKey(host.settings())

  const state = (): TracingState => {
    const { tracing } = host.settings()
    return {
      configured: !tracingMissing(tracing.tool, tracing.tools[tracing.tool], (id) => host.secrets.has(id)),
      secrets: host.secrets.ids(),
      ...(status && { status }),
      testing
    }
  }
  const changed = () => host.changed(state())

  /** Records a send's outcome as the status, when it is still about the tool and address picked. */
  const record = (forKey: string, outcome: ExportOutcome, extra: Partial<TracingResult> = {}): TracingResult => {
    const result: TracingResult = { ok: outcome.ok, at: now(), ...extra, ...(!outcome.ok && { failure: outcome.failure }) }
    if (forKey === key) {
      status = result
      changed()
    }
    return result
  }
  const exporterFor = (destination: Destination, onOutcome: (outcome: ExportOutcome) => void) =>
    host.exporter ? host.exporter(destination, onOutcome) : tracingExporter(destination, onOutcome)

  host.onSettingsChange((settings) => {
    const next = destinationKey(settings)
    if (next !== key) {
      key = next
      status = undefined
    }
    changed()
  })
  host.secrets.onChange(changed)

  return {
    state,
    setSecret(tool, field, value) {
      if (!isTracingTool(tool)) throw new Error(`Unknown tracing tool "${String(tool)}".`)
      const known = TRACING_TOOLS[tool].fields.some((f) => f.kind === 'secret' && f.id === field)
      const header = TRACING_TOOLS[tool].headers && field.startsWith(headerField('')) && isHeaderName(field.slice(headerField('').length))
      if (!known && !header) throw new Error(`${TRACING_TOOLS[tool].name} has no key "${field}".`)
      host.secrets.set(secretId(tool, field), value)
    },
    async sendTest() {
      const settings = host.settings()
      const destination = tracingDestinationOf(settings.tracing, (id) => host.secrets.get(id))
      if (!destination) throw new Error('Fill in the connection first.')
      const forKey = destinationKey(settings)
      testing = true
      changed()
      const started = now()
      let outcome: ExportOutcome = { ok: true }
      try {
        const exporter = exporterFor(destination, (o) => (outcome = o))
        await exportNow(exporter, testTraceSpans(resource, started))
        await exporter.shutdown().catch(() => undefined)
      } finally {
        testing = false
      }
      return record(forKey, outcome, { test: true, ms: Math.max(0, now() - started) })
    }
  }
}
