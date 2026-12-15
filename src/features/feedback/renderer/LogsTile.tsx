import { useState } from 'react'
import { CheckIcon, CopyIcon, ScrollTextIcon } from 'lucide-react'
import { errorsText, logLinesText, type FeedbackDiagnostics } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'
import { setLogs } from './flow'
import { AttachedTile, SentText, TileText } from './Tiles'

interface LogPart {
  key: 'log' | 'errors'
  label: string
  count: string
  /** What is sent, and copied. */
  text: string
  /** The numbered entries of the viewer: a log line or an error (a long one wraps under its number). */
  entries: string[]
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What "App logs" sends, each part only when it holds something (main sends the same): the app log, then the errors. */
function logParts({ log, errors }: FeedbackDiagnostics): LogPart[] {
  const parts: LogPart[] = []
  if (log.length) parts.push({ key: 'log', label: 'Log', count: plural(log.length, 'line'), text: logLinesText(log), entries: log })
  if (errors.length) parts.push({ key: 'errors', label: 'Errors', count: plural(errors.length, 'error'), text: errorsText(errors), entries: errors.map((e) => errorsText([e])) })
  return parts
}

/** "38 lines · 2 errors": the tile's line. */
export const logsDetail = (d: FeedbackDiagnostics) => logParts(d).map((p) => p.count).join(' · ')

/** The app logs in the report: one tile for the log and the errors; a press shows them as sent, × leaves them out. */
export function LogsTile({ diagnostics }: { diagnostics: FeedbackDiagnostics }) {
  const [seeing, setSeeing] = useState(false)
  const parts = logParts(diagnostics)
  return (
    <>
      <AttachedTile label={`See the app logs: ${logsDetail(diagnostics)}`} removeLabel="Leave out the app logs" onOpen={() => setSeeing(true)} onRemove={() => setLogs(false)}>
        <TileText icon={<ScrollTextIcon />} title="App logs" detail={logsDetail(diagnostics)} />
      </AttachedTile>
      <Dialog open={seeing} onOpenChange={setSeeing}>
        <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>App logs</DialogTitle>
            <DialogDescription>What Renshi noted while running, and the errors it hit. Folder names are hidden.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue={parts[0]?.key} className="min-h-0 flex-1">
            <div className="flex items-center gap-2">
              {parts.length > 1 && (
                <TabsList>
                  {parts.map((p) => (
                    <TabsTrigger key={p.key} value={p.key}>
                      {`${p.label} (${p.entries.length})`}
                    </TabsTrigger>
                  ))}
                </TabsList>
              )}
              <CopyButton text={parts.map((p) => p.text).join('\n\n')} />
            </div>
            {parts.map((p) => (
              <TabsContent key={p.key} value={p.key} className="min-h-0 overflow-auto rounded-md border bg-muted/40 p-3">
                <NumberedText part={p} />
              </TabsContent>
            ))}
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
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
    <Button variant="outline" size="sm" className="ml-auto" onClick={copy}>
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}

/** "App logs" as sent, in Preview: each part that holds something, under its name. */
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
