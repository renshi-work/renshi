import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { projectFileLabel, searchProjectFiles } from './search'

/** A folder outside git (walked) holding a small project, and an app repository beside it. */
let root: string
let cwd: string
let appRepo: string
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-project-files-'))
  cwd = join(root, 'shop')
  appRepo = join(root, 'web')
  for (const file of ['src/checkout/pay.ts', 'src/checkout/cart.ts', 'tests/pay.spec.ts', 'README.md', 'node_modules/x/pay.js', '.renshi/sessions/s1/pay.md']) {
    mkdirSync(join(cwd, file, '..'), { recursive: true })
    writeFileSync(join(cwd, file), 'x')
  }
  mkdirSync(join(appRepo, 'api'), { recursive: true })
  writeFileSync(join(appRepo, 'api', 'pay.go'), 'x')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('searching the project files', () => {
  it('ranks equal matches by shorter path, the app repository\'s under its name, and never offers Renshi\'s folders or node_modules', async () => {
    const found = await searchProjectFiles(cwd, appRepo, 'pay')
    expect(found.map((f) => f.file)).toEqual(['web/api/pay.go', 'tests/pay.spec.ts', 'src/checkout/pay.ts'])
    expect(found[2]).toEqual({ path: join(cwd, 'src', 'checkout', 'pay.ts'), file: 'src/checkout/pay.ts', type: 'file' })
    expect((await searchProjectFiles(cwd, appRepo, 'checkout')).map((f) => f.file)).toEqual(['src/checkout', 'src/checkout/pay.ts', 'src/checkout/cart.ts'])
  })

  it('lists a folder\'s own contents for a query ending in "/"', async () => {
    const found = await searchProjectFiles(cwd, undefined, 'src/checkout/')
    expect(found.map((f) => f.file).sort()).toEqual(['src/checkout/cart.ts', 'src/checkout/pay.ts'])
    expect((await searchProjectFiles(cwd, undefined, 'src/')).map((f) => [f.file, f.type])).toEqual([['src/checkout', 'dir']])
  })

  it('shows a path relative to the session\'s folder, or under the app repository\'s name; nothing outside both', () => {
    expect(projectFileLabel(cwd, appRepo, join(cwd, 'src', 'checkout'))).toBe('src/checkout')
    expect(projectFileLabel(cwd, appRepo, join(appRepo, 'api', 'pay.go'))).toBe('web/api/pay.go')
    expect(projectFileLabel(cwd, appRepo, join(root, 'elsewhere.txt'))).toBeNull()
    expect(projectFileLabel(cwd, undefined, cwd)).toBeNull()
  })
})
