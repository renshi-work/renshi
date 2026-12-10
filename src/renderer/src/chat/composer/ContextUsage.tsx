import { cn } from '@/lib/utils'
import type { ChatId } from '../../../../shared/core/ids'
import { useContextUsage } from '@/store/sessions/hooks'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'

const RADIUS = 6
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`
  return String(n)
}

/**
 * A small ring in the composer: how much of the model's context window the conversation fills. Hidden until known. It
 * reads the usage itself, the one part of a chat's meta the composer does not get, so a move re-renders the ring only.
 */
export function ContextUsage({ chatId }: { chatId: ChatId }) {
  const usage = useContextUsage(chatId)
  if (!usage?.window) return null
  const ratio = Math.min(Math.max(usage.used / usage.window, 0), 1)
  const percent = Math.round(ratio * 100)
  const label = `${formatTokens(usage.used)} / ${formatTokens(usage.window)} tokens (${percent}%)`
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          tabIndex={0}
          aria-label={`Context: ${label}`}
          className={cn(
            'flex size-6 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
            ratio >= 0.95 ? 'text-destructive' : ratio >= 0.8 ? 'text-warning' : 'text-muted-foreground'
          )}
        >
          <svg viewBox="0 0 16 16" className="size-3.5 -rotate-90" aria-hidden>
            <circle cx="8" cy="8" r={RADIUS} strokeWidth="2" className="fill-none stroke-border" />
            <circle
              cx="8"
              cy="8"
              r={RADIUS}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
              className="fill-none stroke-current"
            />
          </svg>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="flex-col items-start gap-0.5">
        <span className="font-medium">{label}</span>
        <span>
          {ratio >= 0.8 ? 'The context is nearly full; the agent will compact it soon.' : 'Context window used by this conversation'}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}
