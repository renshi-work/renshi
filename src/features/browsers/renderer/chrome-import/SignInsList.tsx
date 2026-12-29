import { useState } from 'react'
import { BanIcon, ChevronDownIcon, ChevronUpIcon, SearchIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { chromiumBrowserName, type ChromeProfileContents } from '../../shared'
import { SiteMark } from './marks'
import { moreWords, shownGoogle, shownSites, shownState, signInsNote, tickShown, tickSite } from './sites'
import { TextLink } from './TextLink'
import { visitWords } from './words'

/**
 * The sign-ins, site by site (3, 3f, 3g, 6b): a header with the tick over the rows shown, the search and All / None
 * (both on what is shown), the rows by last visit, Google's greyed at the end with why, and Show more.
 */
export function SignInsList({
  contents,
  ticked,
  onTicked,
  query,
  onQuery,
  more,
  onMore
}: {
  contents: ChromeProfileContents
  ticked: ReadonlySet<string>
  onTicked: (ticked: Set<string>) => void
  query: string
  onQuery: (query: string) => void
  more: boolean
  onMore: (more: boolean) => void
}) {
  const shown = shownSites(contents, query, more)
  const google = shownGoogle(contents, query)
  const state = shownState(ticked, shown)
  const [now] = useState(Date.now)
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border bg-card">
      <div className="flex h-10 items-center gap-2.5 border-b bg-muted/50 pr-2 pl-3">
        <Checkbox aria-label="Sign-ins of the sites shown" checked={state} disabled={!shown.length} onCheckedChange={(on) => onTicked(tickShown(ticked, shown, on === true))} />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className="text-sm font-medium whitespace-nowrap">Sign-ins</span>
          <span className="truncate text-xs text-muted-foreground">{signInsNote(contents)}</span>
        </span>
        <InputGroup className="w-44 shrink-0">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput aria-label="Search sites" placeholder="Search sites" spellCheck={false} value={query} onChange={(e) => onQuery(e.target.value)} />
        </InputGroup>
        <span className="flex shrink-0 items-center gap-2 pl-1 text-xs">
          <TextLink disabled={!shown.length || state === true} onClick={() => onTicked(tickShown(ticked, shown, true))}>
            All
          </TextLink>
          <TextLink disabled={!shown.length || state === false} onClick={() => onTicked(tickShown(ticked, shown, false))}>
            None
          </TextLink>
        </span>
      </div>
      <div className="flex max-h-68 flex-col divide-y overflow-y-auto">
        {shown.map((site) => (
          <label key={site.host} className="flex h-8 shrink-0 items-center gap-2.5 px-3 text-2sm">
            <Checkbox checked={ticked.has(site.host)} onCheckedChange={(on) => onTicked(tickSite(ticked, site.host, on === true))} />
            <SiteMark host={site.host} muted={!ticked.has(site.host)} />
            <span className={ticked.has(site.host) ? 'min-w-0 flex-1 truncate' : 'min-w-0 flex-1 truncate text-muted-foreground'}>{site.host}</span>
            {site.fresh && contents.again && <Badge variant="warning">New</Badge>}
            {site.lastVisit && <span className="w-24 shrink-0 truncate text-right text-xs text-muted-foreground">{visitWords(site.lastVisit, now)}</span>}
          </label>
        ))}
        {!shown.length && !google.length && (
          <p className="px-3 py-2 text-2sm text-muted-foreground">
            {query.trim() ? `No site matches “${query.trim()}”.` : `No site in ${contents.profile.name}’s history has a sign-in.`}
          </p>
        )}
        {google.length > 0 && (
          <div className="flex shrink-0 gap-2.5 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <BanIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <p className="min-w-0 flex-1">
              <span className="font-medium text-foreground">{google.join(', ')}</span>
              <br />
              Google sign-ins can’t be brought over: {chromiumBrowserName(contents.profile.browser)} ties them to itself and they stop working within minutes. Sign in to Google in Renshi; the agent asks when it
              needs it.
            </p>
          </div>
        )}
      </div>
      {contents.more.length > 0 && (
        <div className="border-t bg-muted/50 p-1">
          <Button variant="quiet" size="xs" className="w-full justify-start" aria-expanded={more} onClick={() => onMore(!more)}>
            {more ? <ChevronUpIcon data-icon="inline-start" /> : <ChevronDownIcon data-icon="inline-start" />}
            {moreWords(contents, more)}
          </Button>
        </div>
      )}
    </div>
  )
}
