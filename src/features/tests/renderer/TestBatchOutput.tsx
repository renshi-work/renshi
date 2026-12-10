import { useEffect, useState } from 'react'
import { ChevronRightIcon, TerminalIcon } from 'lucide-react'
import type { TestBatch } from '../shared'
import { Button } from '@renshi/design/components/button'
import { CodeBlockCopyButton } from '@renshi/design/components/code-block'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { cn } from '@/lib/utils'
import { testsClient } from './client'

/** Playwright's own output, loaded when opened and followed while the batch runs. */
export function TestBatchOutput({ sessionId, batch, defaultOpen = false }: { sessionId: string; batch: TestBatch; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const [log, setLog] = useState<string | null>(null)
  const running = batch.status === 'running'

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const load = () =>
      void testsClient
        .log(sessionId, batch.id)
        .then((text) => !cancelled && setLog(text))
        .catch(() => !cancelled && setLog(''))
    load()
    const timer = running ? setInterval(load, 1500) : null
    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [open, running, sessionId, batch.id])

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="w-fit">
            <ChevronRightIcon data-icon="inline-start" className={cn('transition-transform', open && 'rotate-90')} />
            <TerminalIcon data-icon="inline-start" />
            Playwright output
          </Button>
        </CollapsibleTrigger>
        {open && log && <CodeBlockCopyButton value={log} title="Copy the output" />}
      </div>
      <CollapsibleContent>
        <pre className="max-h-96 overflow-auto rounded-md border bg-muted p-2.5 font-mono text-xs whitespace-pre-wrap">
          {log === null ? 'Loading…' : log || 'Nothing was printed.'}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  )
}
