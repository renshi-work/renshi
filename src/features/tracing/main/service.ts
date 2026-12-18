import type { Span } from '@opentelemetry/api'
import { resourceFromAttributes, type Resource } from '@opentelemetry/resources'
import { BatchSpanProcessor, TracerProvider, type ReadableSpan, type SpanExporter, type SpanProcessor } from '@opentelemetry/sdk-trace'
import type { TurnUsage } from '../../../shared/core/agents'
import type { TranscriptItem } from '../../../shared/core/transcript'
import {
  TRACING_TOOLS,
  destinationUrl,
  headerField,
  isHeaderName,
  isTracingTool,
  isTraced,
  secretId,
  tracingMissing,
  type TracingResult,
  type TracingSettingsPart,
  type TracingState,
  type TracingToolId
} from '../shared'
import { tracingDestinationOf, tracingKeys, type Destination } from './destination'
import { EXPORT_TIMEOUT_MS, exportNow, tracingExporter, type ExportOutcome } from './exporter'
import { otelSink } from './otel-sink'
import { testTraceSpans } from './test-trace'
import { startTurnTrace, type TurnContext, type TurnTrace } from './turn-trace'

/** What a chat tells when a turn starts: the turn's context, the place it runs in, the values to mask. */
export type TurnBegin = Omit<TurnContext, 'includeContents'> & {
  /** `SessionMeta.project`: a project's path, or No project. */
  project: string
}

/** A turn being traced, fed by the chat (`ChatHost.app.tracer`); times are taken when each call comes. */
export interface TracedTurn {
  item(item: TranscriptItem): void
  usage(usage: TurnUsage): void
  end(outcome: 'done' | 'error' | 'interrupted'): void
}

/** What a chat reaches of tracing: undefined when the turn is not traced. */
export interface TurnTracer {
  begin(turn: TurnBegin): TracedTurn | undefined
}

/**
 * Holds a turn's ended spans until its root ends, then hands them all to the batch: a trace leaves whole when its turn
 * ends, and a turn dropped (tracing turned off meanwhile) sends nothing.
 */
class TurnBuffer implements SpanProcessor {
  private held = new Map<string, ReadableSpan[]>()
  constructor(private next: SpanProcessor) {}
  onStart() {}
  onEnd(span: ReadableSpan) {
    const id = span.spanContext().traceId
    const spans = [...(this.held.get(id) ?? []), span]
    if (span.parentSpanContext) {
      this.held.set(id, spans)
      return
    }
    this.held.delete(id)
    for (const s of spans) this.next.onEnd(s)
  }
  drop(traceId: string) {
    this.held.delete(traceId)
  }
  forceFlush() {
    return this.next.forceFlush()
  }
  shutdown() {
    this.held.clear()
    return this.next.shutdown()
  }
}

/** The batch's rules: sent within 5 s, at most 2,048 waiting (more are dropped), each send 10 s at most. */
const BATCH = { scheduledDelayMillis: 5000, maxQueueSize: 2048, exportTimeoutMillis: EXPORT_TIMEOUT_MS }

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
  /** Other keys Renshi holds (the agents'), masked in every span. */
  heldKeys?(): string[]
}

export interface Tracing extends TurnTracer {
  /** Ends the open turns as interrupted, then sends what is waiting, `ms` at most (quit, an update). */
  flush(ms: number): Promise<void>
  /** Whether anything was traced since launch (a quit has something to wait for). */
  active(): boolean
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

  /** The provider of the destination turns go to now, made at the first traced turn. */
  let pipe: { key: string; provider: TracerProvider; buffer: TurnBuffer; sink: ReturnType<typeof otelSink> } | undefined
  /** The turns under way, each with the place it runs in and its trace's id. */
  const open = new Map<TracedTurn, { project: string; traceId: string; trace: TurnTrace }>()

  const pipeFor = (settings: TracingSettingsPart) => {
    const forKey = destinationKey(settings)
    if (pipe?.key === forKey) return pipe
    const destination = tracingDestinationOf(settings.tracing, (id) => host.secrets.get(id))
    if (!destination) return undefined
    retire()
    const buffer = new TurnBuffer(new BatchSpanProcessor({ exporter: exporterFor(destination, (outcome) => record(forKey, outcome)), ...BATCH }))
    // Never registered as the global provider: Sentry has its own, and the two must not mix.
    const provider = new TracerProvider({ resource, spanProcessors: [buffer] })
    pipe = { key: forKey, provider, buffer, sink: otelSink(provider.getTracer('renshi', host.appVersion)) }
    return pipe
  }
  /** Drops the open turns and lets the old provider send what it has. */
  const retire = () => {
    if (!pipe) return
    const old = pipe
    pipe = undefined
    for (const [turn, t] of open) {
      old.buffer.drop(t.traceId)
      open.delete(turn)
    }
    void old.provider.shutdown().catch(() => undefined)
  }
  const drop = (turn: TracedTurn) => {
    const t = open.get(turn)
    if (!t) return
    pipe?.buffer.drop(t.traceId)
    open.delete(turn)
  }

  host.onSettingsChange((settings) => {
    const next = destinationKey(settings)
    if (next !== key) {
      key = next
      status = undefined
    }
    if (pipe && pipe.key !== next) retire()
    // Off, or a project no longer traced: its open turns send nothing.
    const configured = state().configured
    for (const [turn, t] of open) if (!isTraced(settings, t.project, configured)) drop(turn)
    changed()
  })
  host.secrets.onChange(changed)

  return {
    begin(turn) {
      const settings = host.settings()
      if (!isTraced(settings, turn.project, state().configured)) return undefined
      const p = pipeFor(settings)
      if (!p) return undefined
      const secrets = [...turn.secrets, ...tracingKeys(settings.tracing, (id) => host.secrets.get(id), host.secrets.ids()), ...(host.heldKeys?.() ?? [])]
      const { project: _project, ...context } = turn
      let rootTrace = ''
      const sink: typeof p.sink = {
        ...p.sink,
        start: (name, at, attributes, parent) => {
          const span: Span = p.sink.start(name, at, attributes, parent)
          if (!parent) rootTrace = span.spanContext().traceId
          return span
        }
      }
      const trace = startTurnTrace(sink, { ...context, secrets, includeContents: settings.tracing.includeContents }, now())
      const handle: TracedTurn = {
        item: (item) => open.has(handle) && trace.item(item, now()),
        usage: (usage) => open.has(handle) && trace.usage(usage),
        end: (outcome) => {
          if (!open.delete(handle)) return
          trace.end(outcome, now())
        }
      }
      open.set(handle, { project: turn.project, traceId: rootTrace, trace })
      return handle
    },
    active: () => !!pipe,
    async flush(ms) {
      for (const turn of [...open.keys()]) turn.end('interrupted')
      if (!pipe) return
      await Promise.race([pipe.provider.forceFlush().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))])
    },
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
