import { useState, type ReactNode } from 'react'
import { CheckIcon, CopyIcon, ScrollTextIcon, TriangleAlertIcon } from 'lucide-react'
import { errorsText, logLinesText, type FeedbackDiagnostics } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'
import { SentText, TILE } from './ItemRow'

interface LogPart {
  key: 'log' | 'errors'
  label: string
  count: string
  icon: ReactNode
  /** What is sent, and copied. */
  text: string
  /** The numbered entries of the viewer: a log line or an error (a long one wraps under its number). */
  entries: string[]
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What "Logs" sends, each part only when it holds something (main sends the same): the app log, then the errors. */
function logParts({ log, errors }: FeedbackDiagnostics): LogPart[] {
  const parts: LogPart[] = []
  if (log.length)
    parts.push({ key: 'log', label: 'App logs', count: plural(log.length, 'line'), icon: <ScrollTextIcon />, text: logLinesText(log), entries: log })
  if (errors.length)
    parts.push({ key: 'errors', label: 'Errors', count: plural(errors.length, 'error'), icon: <TriangleAlertIcon />, text: errorsText(errors), entries: errors.map((e) => errorsText([e])) })
  return parts
}

/** The Logs row, on: a tile for the app log and one for the errors, those that hold something; a press shows it as sent. */
export function Logs({ diagnostics }: { diagnostics: FeedbackDiagnostics }) {
  const [seeing, setSeeing] = useState<LogPart['key'] | null>(null)
  const parts = logParts(diagnostics)
  const seen = parts.find((p) => p.key === seeing)
  return (
    <div className="flex gap-2">
      {parts.map((p) => (
        <Button
          key={p.key}
          variant="outline"
          className={cn(TILE, 'flex-col gap-1 text-xs')}
          aria-label={`See ${p.label.toLowerCase()}: ${p.count}`}
          onClick={() => setSeeing(p.key)}
        >
          {p.icon}
          {p.label}
          <span className="text-2xs font-normal text-muted-foreground tabular-nums">{p.count}</span>
        </Button>
      ))}
      <Dialog open={!!seen} onOpenChange={(o) => !o && setSeeing(null)}>
        <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-3xl">
          {/* Copy at the right, clear of the close button. */}
          <DialogHeader className="flex-row items-center gap-2 pr-8">
            <DialogTitle className="flex-1">{seen ? `${seen.label} (${seen.count})` : 'Logs'}</DialogTitle>
            <DialogDescription className="sr-only">The log as it will be sent.</DialogDescription>
            {seen && <CopyButton text={seen.text} />}
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40 p-3">{seen && <NumberedText part={seen} />}</div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** A log part's entries, each under its number (so a wrapped line still counts as one): the counts on its tile. */
function NumberedText({ part }: { part: LogPart }) {
  return (
    <ol className={cn('grid grid-cols-[auto_1fr] gap-x-3 font-mono text-xs', part.key === 'errors' ? 'gap-y-3' : 'gap-y-0.5')}>
      {part.entries.map((entry, i) => (
        <li key={i} className="contents">
          <span className="text-right text-muted-foreground tabular-nums select-none">{i + 1}</span>
          <span className="min-w-0 wrap-break-word whitespace-pre-wrap">{entry}</span>
        </li>
      ))}
    </ol>
  )
}

/** Copies `text`; "Copied" for a moment after. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    report(
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }),
      'Could not copy'
    )
  return (
    <Button variant="outline" size="sm" onClick={copy}>
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}

/** "Logs" as sent, in Preview: each part that holds something, under its name. */
export function LogsText({ diagnostics }: { diagnostics: FeedbackDiagnostics }) {
  return (
    <div className="flex flex-col gap-3">
      {logParts(diagnostics).map((p) => (
        <div key={p.key} className="flex flex-col gap-1">
          <div className="text-xs font-medium">{`${p.label} (${p.count})`}</div>
          <SentText text={p.text} />
        </div>
      ))}
    </div>
  )
}
