import type { ReactNode } from 'react'
import { CircleAlertIcon, TriangleAlertIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The honest warning of the extensions' dialogs: what doesn't work in Renshi (the consent, 2b and 2f), what letting
 * agents use a password manager means (4f); `destructive`: why one can't be added at all.
 */
export function ExtensionCallout({ tone = 'warning', title, children }: { tone?: 'warning' | 'destructive'; title: string; children: ReactNode }) {
  const Icon = tone === 'warning' ? TriangleAlertIcon : CircleAlertIcon
  return (
    <div
      role="note"
      className={cn('flex gap-2.5 rounded-lg border px-3 py-2.5 text-left', tone === 'warning' ? 'border-warning/40 bg-warning/10' : 'border-destructive/30 bg-destructive/5')}
    >
      <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', tone === 'warning' ? 'text-warning-text' : 'text-destructive')} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-2sm text-foreground">
        <p className="font-semibold">{title}</p>
        {children}
      </div>
    </div>
  )
}
