import { cn } from '@renshi/ui'

/** The eight colours of a mailbox's initial (`AccountView.color`), written out for Tailwind to find. */
const COLORS = [
  'bg-project-1 text-project-1-foreground',
  'bg-project-2 text-project-2-foreground',
  'bg-project-3 text-project-3-foreground',
  'bg-project-4 text-project-4-foreground',
  'bg-project-5 text-project-5-foreground',
  'bg-project-6 text-project-6-foreground',
  'bg-project-7 text-project-7-foreground',
  'bg-project-8 text-project-8-foreground'
]

/** A mailbox's coloured initial ("H" for Harbourline), named for screen readers. */
export function MailboxMark({ label, color, className }: { label: string; color: number; className?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn('flex size-4 flex-none items-center justify-center rounded-sm text-2xs font-semibold', COLORS[Math.abs(color) % COLORS.length], className)}
    >
      {label.trim().charAt(0).toUpperCase()}
    </span>
  )
}
