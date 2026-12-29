import { GlobeIcon } from 'lucide-react'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { BrowserSettings } from './BrowserSettings'

/** Settings → Browser: the identities, where links open, the bookmarks bar, the Private browsers' bookmarks (and an identity's page). */
export const browserSettingsPage: SettingsPageEntry<'browser'> = { id: 'browser', label: 'Browser', icon: GlobeIcon, group: 'Personal', Page: BrowserSettings }

/** Settings → Browser's searchable rows. The project page's "Browser identities" row is the project page's (core). */
export const browserSettingRows: SettingEntry[] = [
  {
    id: 'browser-identities',
    page: 'browser',
    label: 'Identities',
    keywords: 'browser identity identities new sign-ins signed in login account cookies profile clear sign out rename delete private language locale accept-language time zone timezone appearance light dark mode description projects give'
  },
  {
    id: 'open-links-in',
    page: 'browser',
    label: 'Open links in',
    keywords: 'links link chat click open main default external browser private identity url'
  },
  {
    id: 'chrome-import',
    page: 'browser',
    label: 'Import from Chrome',
    keywords: 'import chrome brave edge arc vivaldi chromium browser profile sign-ins cookies bookmarks history extensions bring over again keychain'
  },
  { id: 'bookmarks-bar', page: 'browser', label: 'Bookmarks bar', keywords: 'browser bookmarks bar favorites show hide toolbar' },
  {
    id: 'identity-extensions',
    page: 'browser',
    label: 'Extensions',
    keywords:
      'browser extensions extension add-on addon plugin chrome web store 1password password manager bitwarden dark reader react devtools unpacked pin toolbar agents can use it'
  },
  { id: 'private-bookmarks', page: 'browser', label: "Private browsers' bookmarks", keywords: 'browser bookmarks favorites pages links private star mailbox' }
]
