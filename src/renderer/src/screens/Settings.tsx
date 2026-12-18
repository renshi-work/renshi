import { useEffect, useRef } from 'react'
import { FileJsonIcon } from 'lucide-react'
import type { ProviderStatus } from '../../../features/agents/shared'
import { useDefaultBrowser } from '../../../features/links/renderer'
import { Button } from '@renshi/design/components/button'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { ProjectSettingsPage } from '@/settings/ProjectSettingsPage'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { isStaticSettingsPage, type SettingsPageId, type StaticSettingsPageId } from '@/settings/page-ids'
import type { SettingsPageProps } from '@/settings/page-entry'
import { SETTINGS_PAGE_ENTRIES, featureRows, settingsPageGroup } from '@/settings/pages'
import { settingsClient } from '@/lib/clients'
import { report } from '@/lib/report'

/** Where the page on screen was scrolled to, kept when Settings is left. */
let lastScroll = { page: '', top: 0 }

export function Settings({
  page,
  target,
  providers,
  onRefreshProviders,
  onRemoveProject,
  onNavigate,
  leaveForSession
}: {
  page: SettingsPageId
  /**
   * A setting row to scroll to and highlight (settings search, links), or `var:<NAME>:<scope>` /
   * `tab:variables`, which the Variables grids handle themselves.
   */
  target?: { id: string; nonce: number }
  providers: ProviderStatus[]
  onRefreshProviders: () => Promise<void>
  onRemoveProject: (path: string) => void
  /** Pages link to each other, e.g. a project's skills to the Skills page. */
  onNavigate: (page: SettingsPageId, target?: string) => void
  /** `SettingsPageProps.leaveForSession`. */
  leaveForSession?: () => string | null
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const group = settingsPageGroup(page)
  const opened = useRef(false)

  // Coming back to the page Settings was left on (from an app opened there) lands where it was.
  useEffect(() => {
    const viewport = scroller.current?.querySelector('[data-slot="scroll-area-viewport"]')
    if (!viewport) return
    const onScroll = () => (lastScroll = { page, top: viewport.scrollTop })
    viewport.addEventListener('scroll', onScroll, { passive: true })
    return () => viewport.removeEventListener('scroll', onScroll)
  }, [page])

  useEffect(() => {
    const first = !opened.current
    opened.current = true
    if (!target) {
      const top = first && lastScroll.page === page ? lastScroll.top : 0
      scroller.current?.querySelector('[data-slot="scroll-area-viewport"]')?.scrollTo({ top })
      return
    }
    const row = document.getElementById(`setting-${target.id}`)
    if (!row) return
    row.scrollIntoView({ block: 'start', behavior: 'smooth' })
    row.classList.add('bg-accent')
    const t = setTimeout(() => row.classList.remove('bg-accent'), 1200)
    return () => clearTimeout(t)
  }, [page, target])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b pr-3 app-drag">
        <SidebarToggle />
        <Button variant="ghost" size="sm" className="ml-auto app-no-drag" onClick={() => report(settingsClient.openTarget('settings-file'), 'Could not open the settings file')}>
          <FileJsonIcon data-icon="inline-start" />
          Open settings.json
        </Button>
        <TitleBarSpacer />
      </header>
      <ScrollArea ref={scroller} className="min-h-0 flex-1">
        {isStaticSettingsPage(page) ? (
          <StaticPage key={page} page={page} target={target} providers={providers} onRefreshProviders={onRefreshProviders} onNavigate={onNavigate} leaveForSession={leaveForSession} />
        ) : group ? (
          <group.Page page={page} target={target} onNavigate={onNavigate} />
        ) : (
          <ProjectSettingsPage
            key={page}
            cwd={page.slice('project:'.length)}
            target={target}
            onRemove={onRemoveProject}
            onNavigate={onNavigate}
          />
        )}
      </ScrollArea>
    </div>
  )
}

/** A fixed page, from the registry (settings/pages.ts). */
function StaticPage({ page, ...props }: { page: StaticSettingsPageId } & Omit<SettingsPageProps, 'rows' | 'mainBrowser'>) {
  const { Page } = SETTINGS_PAGE_ENTRIES[page]
  const mainBrowser = useDefaultBrowser()
  return <Page {...props} mainBrowser={mainBrowser} rows={featureRows(page).map(({ id, Row }) => <Row key={id} />)} />
}
