import { useEffect, useState, type ReactNode } from 'react'
import { GlobeIcon, LinkIcon } from 'lucide-react'
import type { Bookmark, HistoryPage } from '../shared'
import type { BrowserId } from '../../../shared/core/ids'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { siteIcon } from './browser-history'
import { displayUrl } from './browser-suggestions'
import { isMac } from '@/lib/platform'
import { browsersClient } from './client'

const RECENT = 5

/**
 * A tab with no page yet (drawn by the app: there is no native view until a page loads): the project's environments,
 * the session's first, its bookmarks when the bar is hidden, then the five pages this browser visited last in this
 * project. A click loads one in this tab, ⌘-click in a new one.
 */
export function BrowserNewTabPage({
  browserId,
  projectName,
  environments,
  bookmarks,
  onOpen,
  onEnterUrl
}: {
  browserId: BrowserId
  projectName: string
  environments: { name: string; url: string }[]
  /** Listed only when the bookmarks bar is hidden (else they are right above). */
  bookmarks: Bookmark[]
  onOpen: (url: string, newTab: boolean) => void
  /** Nothing to list yet: the caret goes to the address field. */
  onEnterUrl: () => void
}) {
  const [history, setHistory] = useState<{ pages: HistoryPage[]; favicons: Record<string, string> }>({ pages: [], favicons: {} })
  useEffect(() => {
    let cancelled = false
    void browsersClient.historyPages(browserId).then((h) => !cancelled && setHistory(h), () => {})
    return () => {
      cancelled = true
    }
  }, [browserId])
  const recent = history.pages.filter((p) => p.here).slice(0, RECENT)

  const row = (key: string, url: string, title: string, tag?: string) => (
    <button
      key={key}
      type="button"
      className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-xs outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
      onClick={(e) => onOpen(url, isMac ? e.metaKey : e.ctrlKey)}
      onAuxClick={(e) => e.button === 1 && onOpen(url, true)}
    >
      {siteIcon(history.favicons, url) ? (
        <img src={siteIcon(history.favicons, url)} alt="" className="size-3.5 shrink-0 rounded-sm" />
      ) : (
        <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 shrink truncate">{title || displayUrl(url)}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{title && displayUrl(url)}</span>
      {tag && (
        <Badge variant="secondary" className="shrink-0">
          {tag}
        </Badge>
      )}
    </button>
  )

  const section = (title: string, children: ReactNode[]) =>
    children.length > 0 && (
      <section className="flex flex-col">
        <h3 className="flex h-7 items-center px-2 text-xs font-medium text-muted-foreground">{title}</h3>
        {children}
      </section>
    )

  if (!environments.length && !bookmarks.length && !recent.length) {
    return (
      <Empty className="border-none">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GlobeIcon />
          </EmptyMedia>
          <EmptyTitle>No page open</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={onEnterUrl}>
            <LinkIcon data-icon="inline-start" />
            Enter a URL
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-10">
        {section(
          projectName,
          environments.map((e) => row(`env-${e.name}`, e.url, '', e.name))
        )}
        {section(
          'Bookmarks',
          bookmarks.map((b) => row(`bookmark-${b.id}`, b.url, b.name))
        )}
        {section(
          'Recently visited',
          recent.map((p) => row(`page-${p.url}`, p.url, p.title))
        )}
      </div>
    </div>
  )
}
