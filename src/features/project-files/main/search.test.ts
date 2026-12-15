import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findProjectFiles, projectFileLabel, searchProjectFiles } from './search'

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

describe('the Files tab\'s search', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' })
  let repo: string
  beforeAll(() => {
    repo = join(root, 'repo')
    for (const file of ['src/promo/apply-promo.ts', 'src/promo/apply-promo.test.ts', 'docs/promo-codes.md', '.context/promo.md', '.renshi/sessions/promo.md', 'src/.renshi/promo.md', 'dist/promo.js', 'src/prices/round-money.ts']) {
      mkdirSync(join(repo, file, '..'), { recursive: true })
      writeFileSync(join(repo, file), 'x')
    }
    writeFileSync(join(repo, '.gitignore'), 'dist\n')
    git('init')
  })

  it('finds files only, the best first: those the tree lists, without Renshi\'s files folder nor what git ignores', async () => {
    expect(await findProjectFiles(repo, 'promo')).toEqual({
      files: ['.context/promo.md', 'docs/promo-codes.md', 'src/.renshi/promo.md', 'src/promo/apply-promo.ts', 'src/promo/apply-promo.test.ts'].sort(
        (a, b) => Number(a.includes('apply')) - Number(b.includes('apply')) || a.length - b.length
      ),
      more: false
    })
  })

  it('a folder of the path counts too; letters merely in order only when nothing holds the query', async () => {
    expect((await findProjectFiles(repo, 'src/prices')).files).toEqual(['src/prices/round-money.ts'])
    expect((await findProjectFiles(repo, 'rndmny')).files).toEqual(['src/prices/round-money.ts'])
    expect((await findProjectFiles(repo, 'zzz')).files).toEqual([])
    expect((await findProjectFiles(repo, ' ')).files).toEqual([])
  })

  it('stops at its limit and says so; a folder outside git is searched too, the app repository never', async () => {
    expect(await findProjectFiles(repo, 'promo', 1)).toEqual({ files: ['.context/promo.md'], more: true })
    expect((await findProjectFiles(cwd, 'pay')).files).toEqual(['tests/pay.spec.ts', 'src/checkout/pay.ts'])
  })
})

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
