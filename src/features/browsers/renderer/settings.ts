import { GlobeIcon } from 'lucide-react'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { BrowserSettings } from './BrowserSettings'

/** Settings → Browser: the identities, the bookmarks bar, the Private browsers' bookmarks (and an identity's page). */
export const browserSettingsPage: SettingsPageEntry<'browser'> = { id: 'browser', label: 'Browser', icon: GlobeIcon, group: 'Personal', Page: BrowserSettings }

/** Settings → Browser's searchable rows. The project page's "Browser identities" row is the project page's (core). */
export const browserSettingRows: SettingEntry[] = [
  {
    id: 'browser-identities',
    page: 'browser',
    label: 'Identities',
    keywords: 'browser identity identities new sign-ins signed in login account cookies profile clear sign out rename delete private language locale accept-language time zone timezone appearance light dark mode description projects give'
  },
  { id: 'bookmarks-bar', page: 'browser', label: 'Bookmarks bar', keywords: 'browser bookmarks bar favorites show hide toolbar' },
  { id: 'private-bookmarks', page: 'browser', label: "Private browsers' bookmarks", keywords: 'browser bookmarks favorites pages links private star mailbox' }
]
