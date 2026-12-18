import { TRACING_TOOLS, tracingMissing, type TracingSettings, type TracingState } from '../shared'
import type { DotStatus } from '@/components/StatusDot'
import { relativeTime } from '@/lib/time'

/** The status line of Settings → Tracing: a dot, words, and the tool's own answer in small type. */
export interface TracingStatusLine {
  dot: DotStatus | 'busy'
  words: string
  detail?: string
}

/** What the status line says: a test on its way, what is missing, the last send's result, or nothing tried yet. */
export function tracingStatusLine(tracing: TracingSettings, state: TracingState, now = Date.now()): TracingStatusLine {
  const tool = TRACING_TOOLS[tracing.tool]
  if (state.testing) return { dot: 'busy', words: 'Sending a test trace…' }
  const missing = tracingMissing(tracing.tool, tracing.tools[tracing.tool], (id) => state.secrets.includes(id))
  if (missing === 'url') return { dot: 'off', words: 'No address yet' }
  if (missing === 'project') return { dot: 'off', words: `No ${tool.fields.find((f) => f.kind === 'project')?.label ?? 'project'} yet` }
  if (missing === 'key') return { dot: 'off', words: 'No key yet' }
  const status = state.status
  if (!status) return { dot: 'off', words: 'Not tested yet' }
  if (status.ok) return { dot: 'ok', words: status.test ? `Test trace received · ${status.ms ?? 0} ms` : `Receiving · last trace ${relativeTime(status.at, now)}` }
  const f = status.failure
  if (!f) return { dot: 'error', words: `${tool.name} did not take the trace` }
  const name = tracing.tool === 'other' ? 'The tool' : tool.name
  const answer = [f.status, f.statusText].filter((p) => p !== undefined && p !== '').join(' ')
  const detail = [answer, f.where].filter(Boolean).join(' · ')
  switch (f.kind) {
    case 'refused':
      return { dot: 'error', words: `${name} refused the keys`, detail }
    case 'not-found':
      return { dot: 'error', words: 'Nothing takes traces at this address', detail }
    case 'unreachable':
      return { dot: 'error', words: `Could not reach ${f.where.split('/')[0]}`, detail: f.statusText }
    case 'answered':
      return { dot: 'error', words: `${name} answered ${f.status ?? f.statusText ?? 'with an error'}`, detail }
  }
}
