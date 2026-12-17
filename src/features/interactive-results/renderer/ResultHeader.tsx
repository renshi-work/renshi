import { AppWindow } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'

/** The sites its list names, at most: a page may declare hundreds. */
const LISTED = 12

/**
 * What Renshi says of a page, above it and never inside: the server it is from, what was asked, the sites it loads from.
 * What was asked shortens first, then the server; the sites never do.
 */
export function ResultHeader({ server, asked, sites }: { server: string; asked?: string; sites?: readonly string[] }) {
  return (
    <header className="flex h-8 min-w-0 items-center gap-1.5 px-3 text-xs text-muted-foreground">
      <AppWindow aria-hidden className="size-3.5 shrink-0" />
      <span className="max-w-[45%] shrink-0 truncate font-medium text-foreground">{server}</span>
      <span className="min-w-0 flex-1 truncate">{asked}</span>
      {sites && <Sites sites={sites} />}
    </header>
  )
}

function Sites({ sites }: { sites: readonly string[] }) {
  if (sites.length < 2) return <span className="shrink-0 pl-2">{sites.length ? `Loads from ${sites[0]}` : 'Loads nothing from the web'}</span>
  const listed = sites.slice(0, LISTED)
  const more = sites.length - listed.length
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`Loads from ${[...listed, ...(more ? [`${more} more`] : [])].join(', ')}`}
          className="-mr-1 ml-1 shrink-0 cursor-default rounded-md px-1 py-0.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Loads from {sites[0]} and {sites.length - 1} more
        </button>
      </TooltipTrigger>
      <TooltipContent align="end" side="bottom" className="flex-col items-start gap-0.5">
        {listed.map((site) => (
          <span key={site} className="break-all">
            {site}
          </span>
        ))}
        {more > 0 && <span className="text-muted-foreground">and {more} more</span>}
      </TooltipContent>
    </Tooltip>
  )
}
