import type { ReactNode } from 'react'
import { AppWindow } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'

/** The sites its list names, at most: a page may declare hundreds. */
const LISTED = 12

/**
 * What Renshi says of a page, above it and never inside: the server it is from, the call's tool (what was asked on
 * hover) or the tabs of the turn's calls, the sites it loads from. The tool shortens first, then the server; the sites
 * never do.
 */
export function ResultHeader({ server, title, asked, tabs, sites }: { server: string; title?: string; asked?: string; tabs?: ReactNode; sites?: readonly string[] }) {
  return (
    <header className="flex h-8 min-w-0 items-center gap-1.5 px-3 text-xs text-muted-foreground">
      <AppWindow aria-hidden className="size-3.5 shrink-0" />
      <span className="max-w-[45%] shrink-0 truncate font-medium text-foreground">{server}</span>
      {tabs ?? <CallTitle title={title} asked={asked} />}
      <span className="flex-1" />
      {sites && <Sites sites={sites} />}
    </header>
  )
}

/** The call's tool after the server's or app's name ("Draft replies"), what the agent asked of it on hover. */
export function CallTitle({ title, asked }: { title?: string; asked?: string }) {
  if (!title) return asked ? <span className="min-w-0 truncate">{asked}</span> : null
  if (!asked || asked === title) return <span className="min-w-0 truncate">{title}</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span aria-description={asked} className="min-w-0 truncate">
          {title}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-96 wrap-break-word">
        {asked}
      </TooltipContent>
    </Tooltip>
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
