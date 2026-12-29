import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Settings } from '../../../shared/app-settings'
import type * as Registry from './pages'
import { isMac } from '@/lib/platform'
import { STATIC_SETTINGS_PAGES, settingsPage } from '@/settings/page-ids'

/** Something any property of which, called or not, answers again: what the pages' modules read when they load. */
const anything: unknown = new Proxy(() => anything, { get: () => anything })

let registry: typeof Registry
beforeAll(async () => {
  vi.stubGlobal('window', { api: anything, addEventListener: () => undefined })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  registry = await import('./pages')
})

describe('Settings page registry', () => {
  it('lists the pages with the ids, names and groups they always had, in the sidebar order', () => {
    const { SETTINGS_PAGE_ENTRIES, SETTINGS_PAGES } = registry
    for (const [id, entry] of Object.entries(SETTINGS_PAGE_ENTRIES)) expect(entry.id).toBe(id)
    expect(SETTINGS_PAGES.map((p) => p.id)).toEqual([...STATIC_SETTINGS_PAGES])
    expect(SETTINGS_PAGES.map((p) => `${p.group} / ${p.id} / ${p.label}`)).toEqual([
      'Personal / general / General',
      'Personal / notifications / Notifications',
      'Personal / appearance / Appearance',
      'Personal / shortcuts / Keyboard shortcuts',
      'Personal / voice / Voice',
      'Personal / models / Default models',
      'Personal / git / Git',
      'Personal / browser / Browser',
      'Agents & environment / agents / Agents',
      'Agents & environment / environment / Variables',
      'Agents & environment / profiles / Profiles',
      'Agents & environment / skills / Skills',
      'Agents & environment / tracing / Tracing',
      'More / advanced / Advanced'
    ])
  })

  it('keeps every searchable row, its page and its place in the results', () => {
    const rows = registry.SETTING_ROWS.map((r) => `${r.page}#${r.id}`)
    expect(new Set(rows).size).toBe(rows.length)
    expect(rows).toEqual([
      'general#send-with',
      'general#open-at-login',
      ...(isMac ? [] : ['general#keep-running']),
      'general#keep-awake',
      'general#expand-tools',
      'general#your-name',
      'general#feedback-email',
      'general#data-sent',
      'general#updates',
      'notifications#notify-finish',
      'notifications#notify-approval',
      'notifications#notify-apps',
      'notifications#notification-sound',
      'appearance#theme',
      'shortcuts#shortcuts',
      'voice#voice-model',
      'voice#voice-language',
      'voice#voice-shortcut',
      'voice#voice-microphone',
      'models#loadout',
      'models#default-permissions',
      'git#git-executable',
      'git#branch-prefix',
      'git#rename-branches',
      'git#delete-branches',
      'git#workspaces-dir',
      'git#repos-dir',
      'browser#browser-identities',
      'browser#open-links-in',
      'browser#chrome-import',
      'browser#bookmarks-bar',
      'browser#identity-extensions',
      'browser#private-bookmarks',
      'agents#agent-status',
      'agents#agent-executable',
      'agents#agent-config',
      'environment#env',
      'profiles#profiles',
      'skills#skills',
      'skills#chatgpt-skills',
      'tracing#tracing-enabled',
      'tracing#tracing-tool',
      'tracing#tracing-connection',
      'tracing#tracing-contents',
      'tracing#tracing-projects',
      'advanced#settings-file',
      'apps#all-apps',
      'advanced#data-folder',
      'advanced#reset'
    ])
  })

  it("hands a page the rows features add to it, searchable after the page's own", () => {
    const { featureRows, FEATURE_SETTING_ROWS, SETTING_ROWS } = registry
    expect(featureRows('general').map((r) => r.id)).toEqual(['updates'])
    expect(featureRows('appearance')).toEqual([])
    for (const row of FEATURE_SETTING_ROWS) {
      const entry = SETTING_ROWS.find((r) => r.id === row.id)
      expect(entry && 'Row' in entry).toBe(false)
      expect(SETTING_ROWS.findLastIndex((r) => r.page === row.page)).toBe(SETTING_ROWS.indexOf(entry!))
    }
  })

  it('searches the rows, each installed app and each project page', () => {
    const { searchSettings, pageLabel } = registry
    const settings = { apps: [{ id: 'i1', app: 'you/tracker', name: 'Local Tracker' }] } as unknown as Settings
    const none = { apps: [] } as unknown as Settings
    expect(searchSettings('theme', [], none).map((r) => r.id)).toEqual(['theme'])
    // The data sent to the Renshi team first; the user's own tracing tool (OpenTelemetry) after it.
    expect(searchSettings('telemetry', [], none).map((r) => r.id)).toEqual(['data-sent', 'tracing-tool'])
    expect(searchSettings('privacy', [], none).map((r) => r.id)).toEqual(['data-sent'])
    for (const word of ['tracing', 'traces', 'Langfuse', 'LangSmith', 'Phoenix', 'OpenTelemetry', 'observability']) {
      expect(searchSettings(word, [], none).map((r) => r.page)).toContain('tracing')
    }
    expect(searchSettings('   ', ['/p'], settings)).toEqual([])
    expect(searchSettings('local tracker', [], settings).map((r) => `${r.page} ${r.label}`)).toEqual(['app:i1 Local Tracker'])
    expect(searchSettings('langfuse', ['/work/shop'], none).map((r) => `${r.page}#${r.id}`)).toContain('project:/work/shop#project-tracing')
    expect(searchSettings('run command', ['/work/shop'], none).map((r) => `${r.page}#${r.id}`)).toEqual(['project:/work/shop#project-run'])
    expect(searchSettings('shop', ['/work/shop'], none).map((r) => r.id)).toEqual([
      'project-environments',
      'project-env',
      'project-identities',
      'project-site-views',
      'project-tracing',
      'project-skills',
      'project-app-repo',
      'project-notes',
      'project-worktrees',
      'project-setup',
      'project-run',
      'project-avatar',
      'project-pinned',
      'project-remove'
    ])
    expect(pageLabel('environment')).toBe('Variables')
    expect(pageLabel('apps')).toBe('Marketplace')
    expect(pageLabel('app:x')).toBe('App')
  })

  it('resolves page ids from links, moved ones included', () => {
    expect(settingsPage('downloads')).toBe('browser')
    expect(settingsPage('skills')).toBe('skills')
    expect(settingsPage('tracing')).toBe('tracing')
    expect(settingsPage('apps')).toBe('apps')
    expect(settingsPage('project:/a')).toBe('project:/a')
    expect(settingsPage('nope')).toBeUndefined()
  })
})
