import { useEffect, useState } from 'react'
import { ChevronRightIcon, FileCodeIcon, FlaskConicalIcon, PlayIcon } from 'lucide-react'
import { projectFilesClient } from '../../project-files/renderer'
import type { TestBatch, TestCase, TestRun } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockLine } from '@renshi/design/components/code-block'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { Spinner } from '@renshi/design/components/spinner'
import { DetailBody } from '@/workspace/list-tab/DetailBody'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { DetailHeader } from '@/workspace/list-tab/DetailHeader'
import { DetailSection } from '@/workspace/list-tab/DetailSection'
import { TestLastResult } from './TestLastResult'
import { TestResultDetails } from './TestResultDetails'
import { TestStatusIcon } from './TestStatusIcon'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { attachableTime } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { displayTitle, formatTestDuration, type LastResult, RUN_STATUS_LABELS, runDuration, testSnippet } from './lib'
import { languageFor } from '@/lib/workspace'
import { cn } from '@/lib/utils'

/** More results than this are behind "Show all". */
const RECENT_RESULTS = 5

/**
 * One test case in full, on the page the list tabs share (DetailHeader, DetailBody): what it last
 * did and where it lives on top, then its results in this session (the latest failure open, with
 * its errors and screenshots) and its code, folded.
 */
export function TestCaseDetail({
  sessionId,
  test,
  result,
  history,
  busy,
  onBack,
  onRun,
  onAttach,
  onOpenFile,
  onShowBatch
}: {
  sessionId: string
  test: TestCase
  result: LastResult
  /** Its verdicts in this session, newest first. */
  history: { batch: TestBatch; run: TestRun }[]
  /** A batch is running: nothing else can start. */
  busy: boolean
  /** Set when the list is hidden behind this view (narrow workspace). */
  onBack?: () => void
  onRun: () => void
  onAttach: () => void
  /** Shows a file of the session's folder in the Files tab. */
  onOpenFile: (file: string) => void
  onShowBatch: (batchId: string) => void
}) {
  const [error, setError] = useState('')
  const [allResults, setAllResults] = useState(false)
  const shown = allResults ? history : history.slice(0, RECENT_RESULTS)

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <DetailHeader
        onBack={onBack}
        icon={<TestLastResult result={result} className="size-4" />}
        title={displayTitle(test)}
        badges={
          <>
            <TestLastResult result={result} variant="badge" className="shrink-0" />
            {test.skipped && (
              <Badge variant="outline" className="shrink-0">
                Skipped in the code
              </Badge>
            )}
          </>
        }
        facts={`${test.file}:${test.line}`}
        actions={
          <Button variant="outline" size="sm" disabled={busy} onClick={onRun}>
            <PlayIcon data-icon="inline-start" />
            Run
          </Button>
        }
        attached={false}
        onAttach={onAttach}
        menu={[{ icon: FileCodeIcon, label: 'Show in Files', onSelect: () => onOpenFile(test.file) }]}
      />
      <DetailBody error={error}>
        <div className="px-1.5">
          <DetailFacts
            rows={[
              // Playwright calls them projects; in practice they are the browsers it runs in.
              [
                'Browsers',
                test.projects.length > 0 && (
                  <span className="flex flex-wrap gap-1">
                    {test.projects.map((p) => (
                      <Badge key={p} variant="outline">
                        {p}
                      </Badge>
                    ))}
                  </span>
                )
              ],
              [
                'Tags',
                test.tags.length > 0 && (
                  <span className="flex flex-wrap gap-1">
                    {test.tags.map((tag) => (
                      <Badge key={tag} variant="secondary">
                        {tag}
                      </Badge>
                    ))}
                  </span>
                )
              ]
            ]}
          />
        </div>

        <DetailSection title="Results" count={history.length || undefined}>
          {history.length === 0 ? (
            <p className="px-1.5 text-xs text-muted-foreground">Not run yet</p>
          ) : (
            <div className="flex flex-col gap-1">
              {shown.map(({ batch, run }, i) => (
                <HistoryRow
                  key={batch.id}
                  sessionId={sessionId}
                  batch={batch}
                  run={run}
                  // The latest failure is what you came for: open it right away.
                  defaultOpen={i === 0 && run.results.some((r) => r.errors.length > 0)}
                  onOpenFile={onOpenFile}
                  onShowBatch={onShowBatch}
                  onError={setError}
                />
              ))}
              {history.length > RECENT_RESULTS && (
                <Button variant="ghost" size="xs" className="w-fit text-muted-foreground" onClick={() => setAllResults((v) => !v)}>
                  {allResults ? 'Show fewer' : `Show all ${history.length}`}
                </Button>
              )}
            </div>
          )}
        </DetailSection>

        <CodeSection sessionId={sessionId} test={test} />
      </DetailBody>
    </div>
  )
}

/** One verdict: the row opens on its errors and screenshots, the flask goes to the batch. */
function HistoryRow({
  sessionId,
  batch,
  run,
  defaultOpen,
  onOpenFile,
  onShowBatch,
  onError
}: {
  sessionId: string
  batch: TestBatch
  run: TestRun
  defaultOpen: boolean
  onOpenFile: (file: string) => void
  onShowBatch: (batchId: string) => void
  onError: (message: string) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const expandable = run.results.some((r) => r.errors.length || r.attachments.length) || run.results.length > 1
  const duration = runDuration(run)
  return (
    <Collapsible open={open && expandable} onOpenChange={setOpen} className="rounded-md border">
      <div className="flex items-center gap-2 px-2 py-1.5 text-xs">
        <CollapsibleTrigger asChild disabled={!expandable}>
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-default items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ChevronRightIcon
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && expandable && 'rotate-90', !expandable && 'invisible')}
            />
            <TestStatusIcon status={run.status} />
            <span className={cn('w-14 shrink-0', run.status === 'failed' && 'text-destructive')}>{RUN_STATUS_LABELS[run.status]}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              Batch #{batch.number} · {attachableTime(batch)}
              {batch.environment && ` · ${batch.environment}`}
            </span>
            {run.results.some((r) => r.retry > 0) && <Badge variant="warning">retried</Badge>}
            {duration > 0 && <span className="shrink-0 text-muted-foreground tabular-nums">{formatTestDuration(duration)}</span>}
          </button>
        </CollapsibleTrigger>
        <Button variant="ghost" size="icon-xs" aria-label={`Show batch #${batch.number}`} onClick={() => onShowBatch(batch.id)}>
          <FlaskConicalIcon />
        </Button>
      </div>
      <CollapsibleContent className="flex flex-col gap-3 border-t p-3">
        {run.results.map((result) => (
          <TestResultDetails
            key={result.project}
            sessionId={sessionId}
            batch={batch}
            result={result}
            showProject={run.results.length > 1 || !!result.project}
            onOpenFile={onOpenFile}
            onError={onError}
          />
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The test's code, folded until asked for (its file opens from the header's menu). */
function CodeSection({ sessionId, test }: { sessionId: string; test: TestCase }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-3 border-t px-1.5 pt-3">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex cursor-default items-center gap-1 self-start rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          Code
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Script sessionId={sessionId} test={test} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The test's code, read from its file, numbered from its line. */
function Script({ sessionId, test }: { sessionId: string; test: TestCase }) {
  const [snippet, setSnippet] = useState<{ start: number; text: string } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    projectFilesClient.read(sessionId, test.file).then(
      (content) => {
        if (cancelled) return
        if (content.kind !== 'text') {
          setError('The file is too large to show here.')
          return
        }
        const { start, lines } = testSnippet(content.text, test.line)
        setSnippet({ start, text: lines.join('\n') })
      },
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, test.file, test.line])

  if (error) return <p className="text-xs text-destructive">{error}</p>
  if (!snippet) return <Spinner className="size-4" />
  return <Code text={snippet.text} start={snippet.start} language={languageFor(test.file)} />
}

function Code({ text, start, language }: { text: string; start: number; language: string }) {
  const lines = useHighlightedCode(text, language)
  return (
    <CodeBlock size="sm">
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} />
      </CodeBlockActions>
      <CodeBlockContent lineNumbers startLine={start} className="max-h-96 text-xs/5">
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}
