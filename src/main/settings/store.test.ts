import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.dir, getVersion: () => '0', isPackaged: false } }))

const settingsJson = () => join(userData.dir, 'settings.json')
const asides = () => readdirSync(userData.dir).filter((f) => f.startsWith('settings.json.corrupt-'))

/** A fresh store (it keeps the settings it read), as at launch. */
async function launch() {
  vi.resetModules()
  return import('./index')
}

beforeEach(() => {
  userData.dir = mkdtempSync(join(tmpdir(), 'renshi-settings-'))
})

describe('settings.json that cannot be read', () => {
  it('gives the defaults, keeps the file aside, and a change never writes over the copy', async () => {
    writeFileSync(settingsJson(), '{"theme": "light",, ')
    const { getSettings, applySettingsAction } = await launch()
    expect(getSettings()).toEqual(DEFAULT_SETTINGS)
    expect(asides()).toHaveLength(1)

    applySettingsAction({ type: 'preference', key: 'keepAwake', value: false })
    expect(JSON.parse(readFileSync(settingsJson(), 'utf8'))).toMatchObject({ keepAwake: false })
    expect(readFileSync(join(userData.dir, asides()[0]!), 'utf8')).toBe('{"theme": "light",, ')
  })

  it('keeps the file aside when a migration throws on it, rather than losing it at the next change', async () => {
    const text = JSON.stringify({ theme: 'light', skills: 'not a list' })
    writeFileSync(settingsJson(), text)
    const { getSettings, applySettingsAction } = await launch()
    expect(getSettings().theme).toBe(DEFAULT_SETTINGS.theme)
    applySettingsAction({ type: 'preference', key: 'theme', value: 'system' })
    expect(readFileSync(join(userData.dir, asides()[0]!), 'utf8')).toBe(text)
  })
})

describe.skipIf(process.platform === 'win32')('a change that cannot be saved', () => {
  it('leaves the settings as they were, in memory as on disk', async () => {
    writeFileSync(settingsJson(), JSON.stringify({ theme: 'light' }))
    const { getSettings, applySettingsAction, onSettingsChange } = await launch()
    const heard = vi.fn()
    onSettingsChange(heard)
    getSettings()
    chmodSync(userData.dir, 0o555)
    try {
      expect(() => applySettingsAction({ type: 'preference', key: 'theme', value: 'dark' })).toThrow()
    } finally {
      chmodSync(userData.dir, 0o755)
    }
    expect(getSettings().theme).toBe('light')
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('browser identities saved with Allow / Ask / Never', () => {
  const visit = (project: string, at: number) => JSON.stringify({ id: String(at), at, url: 'https://shop.test', title: '', project }) + '\n'
  const history = (lines: string) => {
    mkdirSync(join(userData.dir, 'browser-history', 'admin'), { recursive: true })
    writeFileSync(join(userData.dir, 'browser-history', 'admin', 'visits.jsonl'), lines)
  }

  it('are migrated and saved at once, so the description kept from the history stays at the next launch', async () => {
    writeFileSync(
      settingsJson(),
      JSON.stringify({
        browserIdentities: [{ id: 'admin', name: 'Admin', createdAt: 1 }],
        projects: {
          '/a': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: 'Admin of A' }] },
          '/b': { browserIdentities: [{ identity: 'admin', agentAccess: 'never', description: 'Admin of B' }] }
        }
      })
    )
    history(visit('/a', 1) + visit('/b', 2))
    const first = await launch()
    expect(first.getSettings().browserIdentities[0].description).toBe('Admin of B')
    const saved = JSON.parse(readFileSync(settingsJson(), 'utf8'))
    expect(saved.browserIdentities[0].description).toBe('Admin of B')
    expect(saved.projects['/a'].browserIdentities).toEqual([{ identity: 'admin' }])
    expect(saved.projects['/b'].browserIdentities).toBeUndefined()

    // Browsing goes on in /a: the description chosen at the migration stays.
    history(visit('/a', 1) + visit('/b', 2) + visit('/a', 3))
    const second = await launch()
    expect(second.getSettings().browserIdentities[0].description).toBe('Admin of B')
  })

  it('leaves an already migrated file unwritten at launch', async () => {
    const text = JSON.stringify({ browserIdentities: [{ id: 'admin', name: 'Admin', createdAt: 1 }], projects: { '/a': { browserIdentities: [{ identity: 'admin' }] } } })
    writeFileSync(settingsJson(), text)
    ;(await launch()).getSettings()
    expect(readFileSync(settingsJson(), 'utf8')).toBe(text)
  })
})
