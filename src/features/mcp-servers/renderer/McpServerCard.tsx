import type { McpServerRow } from '../shared'

/** Where a row's card goes: beside the list, level with the row, or above the list when there is no room beside it. */
export type CardSpot = { beside: true; top: number } | { beside: false }

/**
 * What a row has no room for: why, and where its server is set up. Plain text: part of it comes from the server. Hidden from
 * screen readers, which get it as the row's description.
 */
export function McpServerCard({ row, spot }: { row: McpServerRow; spot: CardSpot }) {
  return (
    <div
      aria-hidden
      data-slot="mcp-server-card"
      className={
        spot.beside
          ? 'pointer-events-none absolute right-full mr-2 w-64 animate-in rounded-lg bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 fade-in-0'
          : 'pointer-events-none absolute inset-x-0 bottom-full mb-2 animate-in rounded-lg bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 fade-in-0'
      }
      style={spot.beside ? { top: spot.top } : undefined}
    >
      <p className="truncate text-sm font-medium">{row.name}</p>
      <p className="line-clamp-6 wrap-anywhere">{row.reason}</p>
      {row.where && <p className="mt-1 wrap-anywhere text-muted-foreground">{row.where}</p>}
    </div>
  )
}
