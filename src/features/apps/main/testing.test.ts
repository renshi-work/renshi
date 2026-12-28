import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AppInstallation } from '../shared'
import { startingSettings, testingConfig, testingDown, TESTING_APP, TESTING_RULES, TESTING_SERVER } from '../shared'

const manifest = JSON.parse(readFileSync(join(__dirname, '../../../../resources/apps/vqa/testing/package.json'), 'utf8')).renshi

const testing = (more: Partial<AppInstallation> = {}, error?: string): AppInstallation =>
  ({
    id: 't',
    app: TESTING_APP,
    name: 'Testing',
    views: [{ id: 'v', name: 'Testing', path: '/', place: 'sessions' }],
    connectors: { [TESTING_SERVER]: { tools: [], ...(error && { error }) } },
    ...more
  }) as AppInstallation
const repo = { path: '/shop', git: true }

describe('the Testing app and the built-in tests it took over', () => {
  it('knows Testing as its manifest says it', () => {
    expect(manifest.id).toBe(TESTING_APP)
    expect(manifest.places).toEqual(TESTING_RULES.places)
    expect(!!manifest.repository).toBe(TESTING_RULES.repository)
    expect(Object.keys(manifest.mcp)).toEqual([TESTING_SERVER])
    expect(manifest.preinstalled).toBe(true)
  })

  it('gives the built-in tests back only where Testing is installed and cannot start', () => {
    expect(testingDown([testing({}, 'The build failed')], '/shop', repo)).toBe('The build failed')
    // Working, or not installed: never.
    expect(testingDown([testing()], '/shop', repo)).toBeUndefined()
    expect(testingDown([], '/shop', repo)).toBeUndefined()
    // In a project that is no Git repository too: Testing is in every project its view covers.
    expect(testingDown([testing({}, 'down')], '/notes', { path: '/notes', git: false })).toBe('down')
    // Not where Testing is: a project its view left out, its server turned off.
    const elsewhere = testing({ views: [{ id: 'v', name: 'Testing', path: '/', place: 'sessions', projects: ['/blog'] }] }, 'down')
    expect(testingDown([elsewhere], '/shop', repo)).toBeUndefined()
    expect(testingDown([testing({ connectors: { tests: { tools: [], error: 'down', off: true } } })], '/shop', repo)).toBeUndefined()
  })

  it("starts Testing on the Playwright config each project chose, then reads Testing's own", () => {
    expect(startingSettings(TESTING_APP, { '/shop': { testConfig: 'e2e/playwright.config.ts' }, '/blog': {} })).toEqual({ projects: { '/shop': { config: 'e2e/playwright.config.ts' } } })
    expect(startingSettings(TESTING_APP, { '/blog': { testConfig: ' ' } })).toBeUndefined()
    expect(startingSettings('vqa/linear', { '/shop': { testConfig: 'playwright.config.ts' } })).toBeUndefined()
    expect(testingConfig([testing({ settings: { projects: { '/shop': { config: 'e2e/playwright.config.ts' } } } })], '/shop')).toBe('e2e/playwright.config.ts')
    expect(testingConfig([testing()], '/shop')).toBeUndefined()
  })
})
