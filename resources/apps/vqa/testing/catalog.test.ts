import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configsOf, findConfigs } from './catalog'

describe('findConfigs', () => {
  let root: string
  beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'testing-configs-'))))
  afterEach(() => rmSync(root, { recursive: true, force: true }))
  const touch = (path: string, under = root) => {
    const parts = path.split('/')
    mkdirSync(join(under, ...parts.slice(0, -1)), { recursive: true })
    writeFileSync(join(under, ...parts), '')
  }

  it('finds a config five folders down, the nearest first, not seven down', () => {
    touch('envs/dev_aws/mygenie/tests/e2e/playwright.config.ts')
    touch('e2e/playwright.config.ts')
    touch('a/b/c/d/e/f/g/playwright.config.ts')
    expect(findConfigs(root)).toEqual(['e2e/playwright.config.ts', 'envs/dev_aws/mygenie/tests/e2e/playwright.config.ts'])
  })

  it('skips dependencies, outputs, hidden folders, links and Python virtual environments, whatever their name', () => {
    for (const dir of ['node_modules', 'target', '__pycache__', 'Pods', 'bower_components', '.git']) touch(`${dir}/playwright.config.ts`)
    touch('venv/pyvenv.cfg')
    touch('venv/lib/playwright.config.ts')
    touch('env/pyvenv.cfg')
    touch('env/playwright.config.ts')
    const outside = mkdtempSync(join(tmpdir(), 'testing-outside-'))
    touch('playwright.config.ts', outside)
    symlinkSync(outside, join(root, 'linked'))
    expect(findConfigs(root)).toEqual([])
    rmSync(outside, { recursive: true, force: true })
    // A plain env or tmp folder is looked in.
    rmSync(join(root, 'env'), { recursive: true })
    touch('env/dev_aws/tests/playwright.config.ts')
    touch('tmp/playwright.config.ts')
    expect(findConfigs(root)).toEqual(['tmp/playwright.config.ts', 'env/dev_aws/tests/playwright.config.ts'])
  })

  it('stops after a number of folders, the deepest first: a big folder never hides a shallow config beside it', () => {
    for (let i = 0; i < 30; i++) mkdirSync(join(root, 'apps', `app${i}`, 'src'), { recursive: true })
    touch('apps/app0/src/playwright.config.ts')
    touch('e2e/playwright.config.ts')
    expect(findConfigs(root, 20)).toEqual(['e2e/playwright.config.ts'])
    expect(findConfigs(root)).toEqual(['e2e/playwright.config.ts', 'apps/app0/src/playwright.config.ts'])
  })

  it("joins a project folder's configs with its sessions' folders', each once", () => {
    const copy = mkdtempSync(join(tmpdir(), 'testing-copy-'))
    touch('playwright.config.ts')
    touch('playwright.config.ts', copy)
    touch('envs/dev_aws/mygenie/tests/e2e/playwright.config.ts', copy)
    expect(configsOf([root, copy])).toEqual(['playwright.config.ts', 'envs/dev_aws/mygenie/tests/e2e/playwright.config.ts'])
    rmSync(copy, { recursive: true, force: true })
  })
})
