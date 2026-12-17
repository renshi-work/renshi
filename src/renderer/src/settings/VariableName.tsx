import { LockIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { cn } from '@/lib/utils'

/** The first column of a Variables grid row: name (lock when secret), tags, description. */
export function VariableName({
  name,
  description,
  secret,
  tags = [],
  muted
}: {
  name: string
  description?: string
  secret?: boolean
  tags?: string[]
  /** The app's own variables (RENSHI_*), read-only. */
  muted?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5">
        {secret && <LockIcon aria-label="Secret" className="size-3 shrink-0 text-muted-foreground" />}
        <span className={cn('truncate font-mono text-xs', muted && 'text-muted-foreground')}>{name}</span>
        {tags.map((tag) => (
          <Badge key={tag} variant="secondary" className="h-4">
            <span className="-mx-0.5 font-normal">{tag}</span>
          </Badge>
        ))}
      </div>
      {description && <span className="truncate text-xs text-muted-foreground">{description}</span>}
    </div>
  )
}
