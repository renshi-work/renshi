import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const asar = require('@electron/asar') as { createPackage: (from: string, to: string) => Promise<void> }
const { writeThirdPartyNotices } = require('../../../scripts/third-party-notices.cjs') as {
  writeThirdPartyNotices: (options: { resourcesDir: string; projectDir: string; electronVersion: string }) => number
}
const projectDir = join(__dirname, '../../..')

describe('THIRD-PARTY-NOTICES.txt of a packaged app', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'notices-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** Packs `files` into app.asar, writes the notices and returns them with the number of packages. */
  async function notices(files: Record<string, string>) {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, 'app', path)), { recursive: true })
      writeFileSync(join(dir, 'app', path), text)
    }
    await asar.createPackage(join(dir, 'app'), join(dir, 'app.asar'))
    const count = writeThirdPartyNotices({ resourcesDir: dir, projectDir, electronVersion: '1.2.3' })
    return { count, text: readFileSync(join(dir, 'THIRD-PARTY-NOTICES.txt'), 'utf8') }
  }
  const pkg = (name: string, license: string) => JSON.stringify({ name, version: '1.0.0', license })

  it("lists each package with its license file, or what its package.json declares, and what the package's files leave out", async () => {
    const { count, text } = await notices({
      'node_modules/one/package.json': pkg('one', 'MIT'),
      'node_modules/one/LICENSE': 'The license of one',
      'node_modules/one/node_modules/@scope/two/package.json': pkg('@scope/two', 'ISC'),
      'node_modules/playwright-core/package.json': pkg('playwright-core', 'Apache-2.0'),
      'node_modules/playwright-core/LICENSE': 'The license of Playwright',
      'node_modules/@openai/codex/package.json': pkg('@openai/codex', 'Apache-2.0')
    })
    expect(count).toBe(4)
    expect(text).toContain('--- one@1.0.0 (MIT)\n\n[LICENSE]\n\nThe license of one')
    expect(text).toContain('--- @scope/two@1.0.0 (ISC)\n\nNo license file in this package.')
    expect(text).toMatch(/The license of Playwright\n\nThis package includes the Codicons font/)
    expect(text).toContain('Copyright 2025 OpenAI')
  })

  it('stops the build when it finds no package', async () => {
    await expect(notices({ 'out/main.js': '' })).rejects.toThrow('no package found')
  })
})

describe("the code highlighter's notices", () => {
  const lib = join(projectDir, 'src/renderer/src/lib')
  const loaded = [...readFileSync(join(lib, 'highlighter.tsx'), 'utf8').matchAll(/import\('shiki\/(?:langs|themes)\/([\w-]+)\.mjs'\)/g)].map((m) => m[1])
  const listed = [...readFileSync(join(lib, 'highlighter-LICENSE.md'), 'utf8').matchAll(/^\| ([a-z][\w-]*) \|/gm)].map((m) => m[1])

  it('name every grammar and theme it loads, and no other', () => {
    expect(loaded).not.toEqual([])
    expect(listed.sort()).toEqual([...loaded].sort())
  })
})
