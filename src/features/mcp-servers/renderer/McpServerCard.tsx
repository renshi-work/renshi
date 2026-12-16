import { cn } from '@/lib/utils'
import type { McpServerRow } from '../shared'

/**
 * What a row has no room for: why, and where its server is set up. Plain text: part of it comes from the server. Hidden from
 * screen readers, which get it as the row's description. `beside`: next to the list, else as wide as it. `top`: from the
 * list's top; without it the card is only there to be measured.
 */
export function McpServerCard({ row, beside, top }: { row: McpServerRow; beside: boolean; top: number | undefined }) {
  return (
    <div
      aria-hidden
      data-slot="mcp-server-card"
      className={cn(
        'pointer-events-none absolute rounded-lg bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10',
        beside ? 'right-full mr-2 w-64' : 'inset-x-0',
        top === undefined ? 'invisible top-0' : 'animate-in duration-100 fade-in-0'
      )}
      style={top === undefined ? undefined : { top }}
    >
      <p className="truncate text-sm font-medium">{row.name}</p>
      <p className="line-clamp-6 wrap-anywhere">{row.reason}</p>
      {row.where && <p className="mt-1 wrap-anywhere text-muted-foreground">{row.where}</p>}
    </div>
  )
}
