import { ExternalLinkIcon, SendIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { TRACING_TOOLS, destinationUrl, tracingMissing, tracingSite, type TracingSettings, type TracingState } from '../shared'
import { StatusDot } from '@/components/StatusDot'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { tracingClient } from './client'
import { tracingStatusLine } from './status-words'

/**
 * Whether traces arrive: the last send's result in words (a live region), "Open ‹tool›" and "Send a test trace", which
 * works with Send traces off. A failure gives the tool's own answer under it, in small type.
 */
export function TracingStatus({ tracing, state }: { tracing: TracingSettings; state: TracingState }) {
  const line = tracingStatusLine(tracing, state)
  const tool = TRACING_TOOLS[tracing.tool]
  const site = tracingSite(tracing.tool, destinationUrl(tracing.tool, tracing.tools[tracing.tool]))
  const ready = !tracingMissing(tracing.tool, tracing.tools[tracing.tool], (id) => state.secrets.includes(id))
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div role="status" aria-live="polite" className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm">
          {line.dot === 'busy' ? <Spinner className="size-4 text-muted-foreground" /> : <StatusDot status={line.dot} />}
          <span className={line.dot === 'ok' || line.dot === 'error' ? undefined : 'text-muted-foreground'}>{line.words}</span>
        </span>
        {line.detail && <span className="ml-4 font-mono text-xs text-muted-foreground">{line.detail}</span>}
      </div>
      <div className="ml-auto flex items-center gap-2">
        {site && (
          <Button variant="outline" size="sm" onClick={() => report(systemClient.openExternal(site), 'Could not open the link')}>
            <ExternalLinkIcon data-icon="inline-start" />
            Open {tool.name}
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={!ready || state.testing} onClick={() => report(tracingClient.sendTest(), 'Could not send the test trace')}>
          {state.testing ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
          Send a test trace
        </Button>
      </div>
    </div>
  )
}
