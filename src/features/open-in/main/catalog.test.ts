import { describe, expect, it } from 'vitest'
import { preferredOpenInApp, type OpenInApp } from '../shared'
import { KNOWN_APPS, KNOWN_BROWSERS, linuxBrowserName, otherCatalog, shortBrowserName, withoutTerminalAlias } from './catalog'

const ids = (apps: { id: string }[]) => apps.map((a) => a.id)

describe('the Open in catalogs', () => {
  it('keeps folders and browsers apart on every OS', () => {
    expect(KNOWN_APPS.every((a) => a.kind !== 'browser')).toBe(true)
    expect(KNOWN_BROWSERS.every((a) => a.kind === 'browser')).toBe(true)
    for (const os of ['windows', 'linux'] as const) {
      expect(otherCatalog(os, 'folders').every((a) => a.kind !== 'browser')).toBe(true)
      expect(otherCatalog(os, 'browsers').every((a) => a.kind === 'browser')).toBe(true)
    }
    expect(ids(otherCatalog('windows', 'folders')).slice(0, 2)).toEqual(['windows-terminal', 'powershell'])
    expect(ids(otherCatalog('linux', 'folders'))).toContain('gnome-terminal')
    expect(ids(otherCatalog('linux', 'browsers'))).toEqual(['chrome', 'chromium', 'firefox', 'edge', 'brave', 'vivaldi', 'opera'])
  })

  it('calls browsers by their short names', () => {
    expect(['Google Chrome', 'Microsoft Edge', 'Mozilla Firefox', 'Brave Browser', 'Safari'].map(shortBrowserName)).toEqual([
      'Chrome',
      'Edge',
      'Firefox',
      'Brave',
      'Safari'
    ])
  })

  it("names Linux's default browser from its desktop id, snaps and flatpaks included", () => {
    expect(linuxBrowserName('firefox.desktop')).toBe('Firefox')
    expect(linuxBrowserName('firefox_firefox.desktop')).toBe('Firefox')
    expect(linuxBrowserName('org.mozilla.firefox.desktop')).toBe('Firefox')
    expect(linuxBrowserName('google-chrome.desktop')).toBe('Chrome')
    expect(linuxBrowserName('')).toBeNull()
    expect(linuxBrowserName('org.gnome.Epiphany.desktop')).toBeNull()
  })

  it("lists Debian's terminal alias only when no other terminal is there", () => {
    const alias = { id: 'x-terminal-emulator', kind: 'terminal' as const }
    const konsole = { id: 'konsole', kind: 'terminal' as const }
    const code = { id: 'vscode', kind: 'editor' as const }
    expect(ids(withoutTerminalAlias([alias, konsole, code]))).toEqual(['konsole', 'vscode'])
    expect(ids(withoutTerminalAlias([alias, code]))).toEqual(['x-terminal-emulator', 'vscode'])
  })
})

describe('preferredOpenInApp', () => {
  const apps: OpenInApp[] = [
    { id: 'finder', name: 'Finder', kind: 'files' },
    { id: 'terminal', name: 'Terminal', kind: 'terminal' },
    { id: 'zed', name: 'Zed', kind: 'editor' },
    { id: 'vscode', name: 'VS Code', kind: 'editor' }
  ]

  it('takes the app picked last while it is installed, else the first editor, else the first app', () => {
    expect(preferredOpenInApp(apps, 'vscode')?.id).toBe('vscode')
    expect(preferredOpenInApp(apps, 'cursor')?.id).toBe('zed')
    expect(preferredOpenInApp(apps.slice(0, 2), 'cursor')?.id).toBe('finder')
    expect(preferredOpenInApp([], 'cursor')).toBeUndefined()
  })
})
