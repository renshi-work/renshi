import { cn } from '@/lib/utils'

/**
 * A browser's kind, in the colour of the text around it: a dashed ring for a private browser
 * (nothing is kept), a ring with a filled centre for an identity (its sign-ins are kept).
 */
export function BrowserKindMark({ kind, className }: { kind: 'private' | 'identity'; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 12 12" fill="none" className={cn('size-3 shrink-0', className)}>
      <circle cx="6" cy="6" r="5.25" stroke="currentColor" strokeWidth="1.5" strokeDasharray={kind === 'private' ? '2.2 1.9' : undefined} />
      {kind === 'identity' && <circle cx="6" cy="6" r="2.25" fill="currentColor" />}
    </svg>
  )
}
