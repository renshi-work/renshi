import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftIcon, FolderIcon, SearchIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Kbd } from '@renshi/design/components/kbd'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem
} from '@renshi/design/components/sidebar'
import type { Project } from '../../../shared/core/projects'
import { registerFindHost } from '../../../features/find/renderer'
import { projectPage, type SettingsPageId } from '@/settings/page-ids'
import type { SettingsSidebarItem } from '@/settings/page-entry'
import { rowPage, SETTINGS_PAGE_GROUPS, SETTINGS_PAGES, searchSettings } from '@/settings/pages'
import { shortcutLabel } from '@/lib/shortcuts'
import { useSettings } from '@/hooks/use-settings'

const GROUPS = ['Personal', 'Agents & environment', 'More'] as const

export function SettingsSidebar({
  page,
  projects,
  backLabel = 'Back',
  onNavigate,
  onBack
}: {
  page: SettingsPageId
  /** "Back to session" when Settings was opened from a chip in a session's chat. */
  backLabel?: string
  /** Most recently used first. */
  projects: Project[]
  /** `target` is a setting row to scroll to. */
  onNavigate: (page: SettingsPageId, target?: string) => void
  onBack: () => void
}) {
  const settings = useSettings()
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const results = searchSettings(
    query,
    projects.map((p) => p.path),
    settings
  )

  // ⌘F focuses the search while settings are open: the key here, and the menu's Find (features/find), whichever comes first.
  useEffect(
    () =>
      registerFindHost({
        command: (command) => {
          if (command.type !== 'find') return
          search.current?.focus()
          search.current?.select()
        }
      }),
    []
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pageItem: SettingsSidebarItem = ({ id, label, icon, badge, active }) => (
    <SidebarMenuItem key={id}>
      <SidebarMenuButton isActive={active ?? page === id} onClick={() => onNavigate(id)}>
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
      {badge && <SidebarMenuBadge>{badge}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )

  return (
    <Sidebar>
      {/* Sits in the title-bar row, right of the macOS traffic lights. */}
      <SidebarHeader className="h-11 shrink-0 flex-row items-center justify-end py-0 app-drag">
        <Button variant="ghost" size="sm" className="app-no-drag" onClick={onBack} title="Back (Esc)">
          <ArrowLeftIcon data-icon="inline-start" />
          {backLabel}
        </Button>
      </SidebarHeader>
      <SidebarHeader className="pt-0">
        <InputGroup className="bg-background">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            ref={search}
            placeholder="Search settings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                // Clear the search instead of leaving settings.
                e.preventDefault()
                setQuery('')
              }
              if (e.key === 'Enter' && results[0]) onNavigate(results[0].page, results[0].id)
            }}
          />
          <InputGroupAddon align="inline-end">
            <Kbd>{shortcutLabel('mod+f')}</Kbd>
          </InputGroupAddon>
        </InputGroup>
      </SidebarHeader>

      <SidebarContent>
        {query ? (
          <SidebarGroup>
            <SidebarGroupLabel>Results</SidebarGroupLabel>
            <SidebarGroupContent>
              {results.length === 0 && <p className="px-2 text-sm text-muted-foreground">No settings match.</p>}
              <SidebarMenu>
                {results.map((r) => (
                  <SidebarMenuItem key={`${r.page}/${r.id}`}>
                    <SidebarMenuButton size="lg" onClick={() => onNavigate(r.page, r.id)}>
                      {r.icon}
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{r.label}</span>
                        <span className="truncate text-xs text-muted-foreground">{rowPage(r)}</span>
                      </span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <>
            {GROUPS.slice(0, 2).map((group) => (
              <SettingsGroup key={group} label={group}>
                {SETTINGS_PAGES.filter((p) => p.group === group).map((p) => pageItem({ id: p.id, label: p.label, icon: <p.icon />, badge: p.Badge && <p.Badge /> }))}
              </SettingsGroup>
            ))}
            {SETTINGS_PAGE_GROUPS.map((group) => (
              <SettingsGroup key={group.label} label={group.label}>
                <group.Items page={page} item={pageItem} />
              </SettingsGroup>
            ))}
            {projects.length > 0 && (
              <SettingsGroup label="Projects">
                {projects.map((p) => pageItem({ id: projectPage(p.path), label: p.name, icon: <FolderIcon /> }))}
              </SettingsGroup>
            )}
            <SettingsGroup label="More">
              {SETTINGS_PAGES.filter((p) => p.group === 'More').map((p) => pageItem({ id: p.id, label: p.label, icon: <p.icon /> }))}
            </SettingsGroup>
          </>
        )}
      </SidebarContent>
    </Sidebar>
  )
}

function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
