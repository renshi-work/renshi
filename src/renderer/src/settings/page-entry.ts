import type { ComponentType, ReactNode } from 'react'
import type { ProviderStatus } from '../../../features/agents/shared'
import type { Settings } from '../../../shared/app-settings'
import type { SettingsPageId, StaticSettingsPageId } from '@/settings/page-ids'

/**
 * A page of Settings, one entry per page id of `STATIC_SETTINGS_PAGES` (settings/page-ids.ts), composed in
 * ./pages.ts: a feature's from its renderer side, the others from ./core-pages.ts. Features may import this file,
 * never ./pages.ts.
 */
export interface SettingsPageEntry<Id extends StaticSettingsPageId = StaticSettingsPageId> {
  id: Id
  /** Its name in the sidebar, the palette and search results. */
  label: string
  icon: ComponentType
  /** The sidebar group it is listed in. */
  group: SettingsPageGroup
  /** The page, in the Settings screen's scroll area. */
  Page: (props: SettingsPageProps) => ReactNode
  /** A mark after its name in the sidebar (something there needs the user), drawn as a component: it may read stores. */
  Badge?: ComponentType
}

export type SettingsPageGroup = 'Personal' | 'Agents & environment' | 'More'

/**
 * Pages a feature adds while Renshi runs, listed as one sidebar group after "Agents & environment" (Settings → Apps: the
 * Marketplace, then one page per installation). Their ids are the dynamic members of `SettingsPageId` the group owns
 * (`apps`, `app:…`, `marketplace:…`); ./pages.ts lists the groups in `SETTINGS_PAGE_GROUPS`.
 */
export interface SettingsPageGroupEntry {
  /** The sidebar group's name. */
  label: string
  /** Whether a page id is one of the group's pages. */
  owns: (page: SettingsPageId) => boolean
  /** A page's name in search results ("Marketplace", "App"). */
  pageLabel: (page: SettingsPageId) => string
  /** The search entries of the pages that come and go with the settings (one per installed app). */
  searchRows: (settings: Settings) => SettingEntry[]
  /** The group's rows in the sidebar, each drawn by `item` (a component: it may read settings and hooks). */
  Items: (props: { page: SettingsPageId; item: SettingsSidebarItem }) => ReactNode
  /** One of its pages, in the Settings screen's scroll area. */
  Page: (props: SettingsGroupPageProps) => ReactNode
}

/** Draws one row of the Settings sidebar; `active` when the page on screen counts as the row's own (an app's listing under the Marketplace). */
export type SettingsSidebarItem = (row: { id: SettingsPageId; label: string; icon: ReactNode; badge?: ReactNode; active?: boolean }) => ReactNode

/** What the Settings screen hands a group's page. */
export interface SettingsGroupPageProps {
  page: SettingsPageId
  target?: { id: string; nonce: number }
  onNavigate: (page: SettingsPageId, target?: string) => void
}

/** What the Settings screen hands every page (each takes what it needs). */
export interface SettingsPageProps {
  /**
   * A setting row to scroll to and highlight (settings search, links), or a target the page handles itself
   * (`var:<NAME>:<scope>`, `tab:variables`, `identity:<id>`, `skill:<id>`, `agent:<provider>`, `profile:<id>`).
   */
  target?: { id: string; nonce: number }
  providers: ProviderStatus[]
  onRefreshProviders: () => Promise<void>
  /** The computer's default browser ("Arc"); null when the OS does not say. */
  mainBrowser: string | null
  /** Pages link to each other, e.g. Default models to Agents. */
  onNavigate: (page: SettingsPageId, target?: string) => void
  /** The rows features add to this page (`SettingRowEntry`), for a page of `FeatureRowsPage` to render after its own. */
  rows: ReactNode
  /**
   * Leaves Settings for the session they were opened from (else the one shown last) and gives its id, for what a page
   * opens there (Settings → Browser: the Chrome Web Store on an identity); null when there is none, and Settings stay.
   */
  leaveForSession?: () => string | null
}

/** The pages that render the rows features add to them (`SettingsPageProps.rows`): a page joins once it renders them. */
export type FeatureRowsPage = 'general' | 'appearance'

/**
 * A setting row a feature adds to a page it does not own: its search entry, and the row itself, which the page renders
 * after its own rows. A feature exports it from its renderer side; ./pages.ts lists it in `FEATURE_SETTING_ROWS`.
 */
export interface SettingRowEntry extends SettingEntry {
  page: FeatureRowsPage
  Row: ComponentType
}

/**
 * One searchable setting (Settings' search box). `id` is the anchor of its row (see SettingRow), `page` the page
 * holding it. A feature's rows on its own page come with that page; on a core page they are `SettingRowEntry`s.
 */
export interface SettingEntry {
  id: string
  page: SettingsPageId
  label: string
  description?: string
  keywords?: string
  /** The name of its page, when the registry has none of its own for it (an installed app's). */
  pageName?: string
  /** Its mark in the results (an app's logo). */
  icon?: ReactNode
}
