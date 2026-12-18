import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace'
import type { TracingFailure } from '../shared'
import type { Destination } from './destination'
import { tracingFailure } from './failure'

/** How long one send may take, retries included. */
export const EXPORT_TIMEOUT_MS = 10_000

/** What became of one send. */
export type ExportOutcome = { ok: true } | { ok: false; failure: TracingFailure }

/**
 * An OTLP/HTTP (protobuf) exporter to the destination, telling `record` how each send went. The headers are asked for
 * on each send (the keychain may have changed); a failure's words never carry one.
 */
export function tracingExporter(destination: Destination, record: (outcome: ExportOutcome) => void, timeoutMs = EXPORT_TIMEOUT_MS): SpanExporter {
  const inner = new OTLPTraceExporter({ url: destination.url, headers: async () => destination.headers(), timeoutMillis: timeoutMs })
  return {
    export(spans: ReadableSpan[], done) {
      inner.export(spans, (result) => {
        record(result.code === 0 ? { ok: true } : { ok: false, failure: tracingFailure(result.error, destination.url) })
        done(result)
      })
    },
    shutdown: () => inner.shutdown(),
    forceFlush: () => inner.forceFlush()
  }
}

/** Sends spans at once (the test trace), resolving with how it went. */
export function exportNow(exporter: SpanExporter, spans: ReadableSpan[]): Promise<void> {
  return new Promise((resolve) => exporter.export(spans, () => resolve()))
}
