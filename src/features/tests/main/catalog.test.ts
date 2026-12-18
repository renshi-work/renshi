import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { catalogOf, detectTests, findTestCases, pickConfig, testCaseId, type JsonReport } from './catalog'

/** What `playwright test --list --reporter=json` wrote for a config in /work/shop/e2e (trimmed to what we read). */
const REPORT = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'list-report.json'), 'utf8')) as JsonReport

describe('catalogOf', () => {
  const catalog = catalogOf(REPORT, '/work/shop', 'e2e/playwright.config.ts', 42)

  it('makes one case per test(), paths relative to the session folder, sorted by file and line', () => {
    expect(catalog.tests.map((t) => `${t.file}:${t.line} ${[...t.describes, t.title].join(' › ')}`)).toEqual([
      'e2e/checkout/cart.spec.ts:8 adds an item',
      'e2e/checkout/cart.spec.ts:30 Login › rejects a wrong password',
      'e2e/login.spec.ts:3 shows the sign-in page @smoke',
      'e2e/login.spec.ts:12 Login › rejects a wrong password',
      'e2e/login.spec.ts:20 Login › remembers the user'
    ])
    expect(catalog).toMatchObject({ config: 'e2e/playwright.config.ts', listedAt: 42 })
  })

  it('collapses the Playwright projects a test runs in, and keeps the named projects of the config', () => {
    const smoke = catalog.tests.find((t) => t.line === 3)!
    expect(smoke.projects).toEqual(['chromium', 'firefox', 'webkit'])
    expect(catalog.projects).toEqual(['chromium', 'firefox'])
  })

  it('reads tags without their "@", and marks a test skipped in every project', () => {
    const slow = catalog.tests.find((t) => t.line === 20)!
    expect(slow).toMatchObject({ tags: ['slow'], skipped: true })
    expect(catalog.tests.find((t) => t.line === 3)).toMatchObject({ tags: ['smoke'], skipped: undefined })
  })

  it('gives each case an id from its file and title path, never its line', () => {
    const wrong = catalog.tests.filter((t) => t.title === 'rejects a wrong password')
    expect(wrong[0].id).not.toBe(wrong[1].id)
    expect(wrong[1].id).toBe(testCaseId('e2e/login.spec.ts', ['Login'], 'rejects a wrong password'))
    expect(wrong[1].id).toMatch(/^[0-9a-f]{24}$/)
  })

  it("keeps Playwright's loading errors, without terminal colours", () => {
    expect(catalog.errors).toEqual(["Error: Cannot find module './helpers'"])
  })

  it('finds cases by every word of a query in the title path, file or @tags', () => {
    expect(findTestCases(catalog).length).toBe(5)
    expect(findTestCases(catalog, 'login WRONG').map((t) => t.line)).toEqual([30, 12])
    expect(findTestCases(catalog, '@smoke').map((t) => t.line)).toEqual([3])
    expect(findTestCases(catalog, 'cart').map((t) => t.line)).toEqual([8, 30])
  })
})

describe('detectTests', () => {
  let root: string
  beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'renshi-detect-'))))
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const touch = (...parts: string[]) => {
    mkdirSync(join(root, ...parts.slice(0, -1)), { recursive: true })
    writeFileSync(join(root, ...parts), '')
  }

  it('lists Playwright configs shallowest first, down to six folders, skipping dependencies and hidden folders', async () => {
    touch('e2e', 'playwright.config.ts')
    touch('playwright.config.mjs')
    touch('node_modules', 'pkg', 'playwright.config.ts')
    touch('.renshi', 'playwright.config.ts')
    touch('envs', 'dev', 'app', 'tests', 'e2e', 'playwright.config.ts')
    touch('a', 'b', 'c', 'd', 'e', 'f', 'g', 'playwright.config.ts')
    expect(await detectTests(root)).toEqual({
      framework: 'playwright',
      configs: ['playwright.config.mjs', join('e2e', 'playwright.config.ts'), join('envs', 'dev', 'app', 'tests', 'e2e', 'playwright.config.ts')]
    })
  })

  it('skips large non-source folders and Python virtual environments, whatever their name', async () => {
    for (const dir of ['target', '__pycache__', 'Pods', 'bower_components']) touch(dir, 'playwright.config.ts')
    touch('venv', 'pyvenv.cfg')
    touch('venv', 'lib', 'playwright.config.ts')
    touch('env', 'pyvenv.cfg')
    touch('env', 'playwright.config.ts')
    expect(await detectTests(root)).toBeUndefined()
    // A plain folder named env or tmp is looked in.
    rmSync(join(root, 'env'), { recursive: true })
    touch('env', 'dev_aws', 'mygenie', 'tests', 'e2e', 'playwright.config.ts')
    touch('tmp', 'playwright.config.ts')
    expect((await detectTests(root))?.configs).toEqual([join('tmp', 'playwright.config.ts'), join('env', 'dev_aws', 'mygenie', 'tests', 'e2e', 'playwright.config.ts')])
  })

  it('stops after a number of folders, the deepest first: a big folder never hides a shallow config beside it', async () => {
    for (let i = 0; i < 30; i++) mkdirSync(join(root, 'apps', `app${i}`, 'src'), { recursive: true })
    touch('apps', 'app0', 'src', 'playwright.config.ts')
    touch('e2e', 'playwright.config.ts')
    // The root, apps, e2e, then 17 of the 30 apps: e2e's config is found, nothing two levels down is.
    expect((await detectTests(root, 20))?.configs).toEqual([join('e2e', 'playwright.config.ts')])
    expect((await detectTests(root))?.configs).toEqual([join('e2e', 'playwright.config.ts'), join('apps', 'app0', 'src', 'playwright.config.ts')])
  })

  it('finds nothing in a folder without one', async () => {
    touch('src', 'index.ts')
    expect(await detectTests(root)).toBeUndefined()
  })

  it('uses the config chosen in Project settings while it exists, else the shallowest', () => {
    const tests = { framework: 'playwright' as const, configs: ['playwright.config.ts', 'e2e/playwright.config.ts'] }
    expect(pickConfig(tests, 'e2e/playwright.config.ts')).toBe('e2e/playwright.config.ts')
    expect(pickConfig(tests, 'gone/playwright.config.ts')).toBe('playwright.config.ts')
    expect(pickConfig(undefined, 'playwright.config.ts')).toBeUndefined()
  })
})
