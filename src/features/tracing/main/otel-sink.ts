import { ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api'
import type { SpanSink } from './turn-trace'

/**
 * The span builder's sink on an OpenTelemetry tracer of our own provider. Each span's parent is passed explicitly
 * (`trace.setSpan` on the root context): nothing reads or sets the global context Sentry installs.
 */
export function otelSink(tracer: Tracer): SpanSink<Span> {
  return {
    start: (name, at, attributes, parent) =>
      tracer.startSpan(name, { startTime: at, attributes, kind: SpanKind.INTERNAL, root: !parent }, parent ? trace.setSpan(ROOT_CONTEXT, parent) : ROOT_CONTEXT),
    set: (span, attributes) => void span.setAttributes(attributes),
    fail: (span, description) => void span.setStatus({ code: SpanStatusCode.ERROR, message: description }),
    end: (span, at) => span.end(at)
  }
}
