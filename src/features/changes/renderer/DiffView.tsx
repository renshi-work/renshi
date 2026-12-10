import { useMemo } from 'react'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { cn } from '@/lib/utils'
import { parseDiff } from './lib'

/** A unified diff as rows with old/new line numbers. */
export function DiffView({ diff }: { diff: string }) {
  const lines = useMemo(() => parseDiff(diff), [diff])

  if (!lines.length) return <p className="p-4 text-xs text-muted-foreground">No textual changes.</p>

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="min-w-max py-1 font-mono text-xs/5">
        {lines.map((line, i) =>
          line.kind === 'hunk' ? (
            <div key={i} className="bg-muted/50 px-3 text-muted-foreground">
              {line.text}
            </div>
          ) : line.kind === 'note' ? (
            <div key={i} className="px-3 text-muted-foreground italic">
              {line.text}
            </div>
          ) : (
            <div
              key={i}
              className={cn(
                'flex',
                line.kind === 'add' && 'bg-success/10',
                line.kind === 'del' && 'bg-destructive/10'
              )}
            >
              <span className="w-10 shrink-0 pr-2 text-right text-muted-foreground/60 select-none">{line.oldLine ?? ''}</span>
              <span className="w-10 shrink-0 pr-2 text-right text-muted-foreground/60 select-none">{line.newLine ?? ''}</span>
              <span
                className={cn(
                  'w-4 shrink-0 select-none',
                  line.kind === 'add' && 'text-success',
                  line.kind === 'del' && 'text-destructive'
                )}
              >
                {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ''}
              </span>
              <span className="pr-4 whitespace-pre">{line.text}</span>
            </div>
          )
        )}
      </div>
    </ScrollArea>
  )
}
