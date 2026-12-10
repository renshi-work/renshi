import { CircleDashedIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { TestStatusIcon } from './TestStatusIcon'
import { LAST_RESULT_LABELS, type LastResult } from './lib'
import { cn } from '@/lib/utils'

/**
 * What a test case last did, as the list row, the filter and the detail header all say it.
 * `mark` is the icon alone (the row), `label` adds the words, `badge` is the detail header's pill.
 */
export function TestLastResult({ result, variant = 'mark', className }: { result: LastResult; variant?: 'mark' | 'label' | 'badge'; className?: string }) {
  const label = LAST_RESULT_LABELS[result]
  const muted = result === 'not-run' || result === 'skipped'
  const icon =
    result === 'not-run' ? (
      <CircleDashedIcon aria-label={label} className={cn('size-3.5 shrink-0 text-muted-foreground/60', variant === 'mark' && className)} />
    ) : (
      <TestStatusIcon status={result} className={variant === 'mark' ? className : undefined} />
    )
  if (variant === 'mark') return icon
  if (variant === 'badge') {
    return (
      <Badge variant="outline" className={className}>
        {icon}
        <span className={cn(muted && 'text-muted-foreground')}>{label}</span>
      </Badge>
    )
  }
  return (
    <span className={cn('flex items-center gap-1.5', className)}>
      {icon}
      <span className={cn('truncate', muted && 'text-muted-foreground')}>{label}</span>
    </span>
  )
}
