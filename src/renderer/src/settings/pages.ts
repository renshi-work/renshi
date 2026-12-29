import { appsSettingsGroup } from '../../../features/apps/renderer'
import { agentsSettingRows, agentsSettingsPage, modelsSettingRows, modelsSettingsPage } from '../../../features/agents/renderer'
import { browserSettingRows, browserSettingsPage } from '../../../features/browsers/renderer'
import { notificationsSettingRows, notificationsSettingsPage } from '../../../features/notifications/renderer'
import { skillsSettingRows, skillsSettingsPage } from '../../../features/skills/renderer'
import { tracingSettingRows, tracingSettingsPage } from '../../../features/tracing/renderer'
import { updatesSettingRow } from '../../../features/updates/renderer'
import { voiceSettingRows, voiceSettingsPage } from '../../../features/dictation/renderer'
import type { Settings } from '../../../shared/app-settings'
import { projectName } from '@/lib/sessions'
import { STATIC_SETTINGS_PAGES, type SettingsPageId, type StaticSettingsPageId } from '@/settings/page-ids'
import {
  CORE_SETTING_ROWS,
  advancedPage,
  appearancePage,
  environmentPage,
  generalPage,
  gitPage,
  profilesPage,
  projectSettingRows,
  shortcutsPage
} from './core-pages'
import type { SettingEntry, SettingRowEntry, SettingsPageEntry, SettingsPageGroupEntry } from './page-entry'

/**
 * Every fixed Settings page, by id: a page of `STATIC_SETTINGS_PAGES` without an entry here fails typecheck. A
 * feature's entry comes from its renderer side (`features/<name>/renderer`); see ./page-entry.ts.
 */
export const SETTINGS_PAGE_ENTRIES = {
  general: generalPage,
  notifications: notificationsSettingsPage,
  appearance: appearancePage,
  shortcuts: shortcutsPage,
  voice: voiceSettingsPage,
  models: modelsSettingsPage,
  git: gitPage,
  browser: browserSettingsPage,
  agents: agentsSettingsPage,
  environment: environmentPage,
  profiles: profilesPage,
  skills: skillsSettingsPage,
  tracing: tracingSettingsPage,
  advanced: advancedPage
} satisfies { [K in StaticSettingsPageId]: SettingsPageEntry<K> }

/** The pages in the sidebar's order. */
export const SETTINGS_PAGES: SettingsPageEntry[] = STATIC_SETTINGS_PAGES.map((id): SettingsPageEntry => SETTINGS_PAGE_ENTRIES[id])

/** The groups of pages features add while Renshi runs, after "Agents & environment" in the sidebar. */
export const SETTINGS_PAGE_GROUPS: SettingsPageGroupEntry[] = [appsSettingsGroup]

/** The group a page belongs to, if any. */
export const settingsPageGroup = (id: SettingsPageId): SettingsPageGroupEntry | undefined => SETTINGS_PAGE_GROUPS.find((g) => g.owns(id))

/** The rows features add to core pages, each page rendering its own after the rows it has (`SettingsPageProps.rows`). */
export const FEATURE_SETTING_ROWS: SettingRowEntry[] = [updatesSettingRow]

/** The rows features add to a page. */
export const featureRows = (page: SettingsPageId): SettingRowEntry[] => FEATURE_SETTING_ROWS.filter((r) => r.page === page)

/** Each feature row's search entry after its page's core rows, where the page shows it. */
function withFeatureRows(core: SettingEntry[], rows: SettingRowEntry[]): SettingEntry[] {
  const all = [...core]
  for (const { Row: _row, ...entry } of rows) {
    const last = all.findLastIndex((e) => e.page === entry.page)
    all.splice(last === -1 ? all.length : last + 1, 0, entry)
  }
  return all
}

/** The searchable rows of the pages features own, each page's rows a list. */
const FEATURE_PAGE_ROWS: SettingEntry[][] = [notificationsSettingRows, voiceSettingRows, modelsSettingRows, browserSettingRows, agentsSettingRows, skillsSettingRows, tracingSettingRows]

/** A feature page's rows after the rows of the pages before it in the sidebar. */
function withPageRows(core: SettingEntry[], pages: SettingEntry[][]): SettingEntry[] {
  const all = [...core]
  const rank = (page: SettingsPageId) => (STATIC_SETTINGS_PAGES as readonly string[]).indexOf(page)
  for (const rows of pages) {
    const own = rank(rows[0].page)
    const last = all.findLastIndex((e) => rank(e.page) !== -1 && rank(e.page) < own)
    all.splice(last + 1, 0, ...rows)
  }
  return all
}

/** The searchable rows of every page but the projects' (`projectSettingRows`), in the order search lists them. */
export const SETTING_ROWS: SettingEntry[] = withFeatureRows(withPageRows(CORE_SETTING_ROWS, FEATURE_PAGE_ROWS), FEATURE_SETTING_ROWS)

/** The name of the page a row is on, as results show it. */
export const rowPage = (row: SettingEntry): string => row.pageName ?? pageLabel(row.page)

export function pageLabel(id: SettingsPageId): string {
  if (id.startsWith('project:')) return projectName(id.slice('project:'.length))
  const group = settingsPageGroup(id)
  if (group) return group.pageLabel(id)
  return SETTINGS_PAGES.find((p) => p.id === id)?.label ?? id
}

/** Every searchable row: the fixed pages', the groups' pages of the moment (installed apps), the projects'. */
export const allSettingRows = (projects: string[], settings: Settings): SettingEntry[] => [
  ...SETTING_ROWS,
  ...SETTINGS_PAGE_GROUPS.flatMap((g) => g.searchRows(settings)),
  ...projects.flatMap(projectSettingRows)
]

/** The rows matching every word of the query. */
export function searchSettings(query: string, projects: string[], settings: Settings): SettingEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return allSettingRows(projects, settings).filter((e) => {
    const haystack = `${e.label} ${rowPage(e)} ${e.description ?? ''} ${e.keywords ?? ''}`.toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
}
