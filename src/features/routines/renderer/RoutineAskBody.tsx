import { ShieldQuestionIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { cn } from '@/lib/utils'
import type { RoutineAsk } from '../shared'
import { changeParts } from './ask-change'

/**
 * The approval card of a routine tool ("Create this routine?"), inside core's `AskCard`, which answers its keys: the
 * rows say what is created, changed (before and after) or deleted.
 */
export function RoutineAskBody({ ask, count, onRespond }: { ask: RoutineAsk; count?: string; onRespond: (decision: 'allow' | 'deny') => void }) {
  return (
    <>
      <div className="flex items-start gap-2">
        <ShieldQuestionIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{ask.title}</div>
        {count && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count}</span>}
      </div>
      <dl className="flex flex-col gap-1 rounded-lg border bg-muted/50 px-3 py-2 text-sm/5">
        {ask.rows.map(({ label, value, before }) => (
          <div key={label} className="flex">
            <dt className="w-21 shrink-0 text-muted-foreground">{label}</dt>
            <dd className="max-h-40 min-w-0 flex-1 overflow-y-auto wrap-anywhere whitespace-pre-wrap">{before === undefined ? value : <Changed before={before} after={value} />}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => onRespond('deny')}>
          Deny <Kbd>Esc</Kbd>
        </Button>
        <Button variant={ask.destructive ? 'destructive' : 'default'} size="sm" data-ask-default onClick={() => onRespond('allow')}>
          {ask.confirm} <Kbd>↵</Kbd>
        </Button>
      </div>
    </>
  )
}

function Changed({ before, after }: { before: string; after: string }) {
  const parts = changeParts(before, after)
  return parts.map(({ kind, text }, i) => {
    const Tag = kind === 'removed' ? 'del' : kind === 'added' ? 'ins' : 'span'
    return (
      <span key={i}>
        {/* Whole values side by side have no space of their own between them. */}
        {i > 0 && !/\s$/.test(parts[i - 1].text) && ' '}
        <Tag className={cn('no-underline', kind !== 'added' && 'text-muted-foreground', kind === 'removed' && 'line-through')}>{text}</Tag>
      </span>
    )
  })
}
