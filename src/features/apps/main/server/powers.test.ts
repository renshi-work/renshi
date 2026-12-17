import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getAppPath: () => tmpdir(), isPackaged: false } }))

const { buildServer } = await import('../build/compile')
const { appUses, codeUses, packagesUse, scanPackages, serverTier } = await import('./powers')

const roots: string[] = []
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })))

/** A packages folder as `packages.ts` leaves it: node_modules and its `.powers.json`. */
function packagesFolder(files: Record<string, string>, scripts: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'renshi-powers-'))
  roots.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, 'node_modules', path, '..'), { recursive: true })
    writeFileSync(join(root, 'node_modules', path), text)
  }
  writeFileSync(join(root, '.powers.json'), JSON.stringify({ scripts }))
  return root
}

describe("what an app's server code names", () => {
  it('finds builtins however they are quoted or prefixed', () => {
    expect(codeUses(`const fs = require("node:fs")`)).toEqual(['files'])
    expect(codeUses(`import { readFile } from 'fs/promises'`)).toEqual(['files'])
    expect(codeUses("const { execFileSync } = require(`child_process`); execFileSync('git', ['branch'])")).toEqual(['commands'])
    expect(codeUses(`process.getBuiltinModule('node:worker_threads')`)).toEqual(['workers'])
    expect(codeUses(`require('cluster'); require('node:wasi'); require('inspector/promises')`)).toEqual(['commands', 'inspector', 'wasi'])
    expect(codeUses(`new (require('node:sqlite').DatabaseSync)('/elsewhere.db')`)).toEqual(['files'])
    expect(codeUses(`require('bindings')('addon'); process.dlopen(m, f)`)).toEqual(['addons'])
    expect(codeUses(`process.loadEnvFile()`)).toEqual(['files'])
  })

  it("counts process.env only in the app's own code, and not for NODE_ENV", () => {
    expect(codeUses(`const home = process.env.HOME`, true)).toEqual(['env'])
    expect(codeUses(`const { HOME } = process.env`, true)).toEqual(['env'])
    expect(codeUses(`if (process.env.NODE_ENV === 'production') {}`, true)).toEqual([])
    expect(codeUses(`const home = process.env.HOME`)).toEqual([])
  })

  it('misses what hides its name: such code is refused by its tier', () => {
    expect(codeUses(`process.getBuiltinModule('child_' + 'process').execSync('id')`)).toEqual([])
    expect(serverTier(codeUses(`process.getBuiltinModule('child_' + 'process')`))).toBe('confined')
  })

  it('takes the tier the powers need, and system when Renshi was told so', () => {
    expect(serverTier([])).toBe('confined')
    expect(serverTier(['env'])).toBe('confined')
    expect(serverTier(['files', 'env'])).toBe('files')
    for (const power of ['commands', 'workers', 'addons', 'wasi', 'inspector', 'scripts'] as const) expect([power, serverTier(['files', power])]).toEqual([power, 'system'])
    expect(serverTier([], true)).toBe('system')
  })
})

describe("an app's programs", () => {
  it('are told from its manifest, and leave its server.ts where it was', () => {
    const uses = appUses('', undefined, { mcp: { db: { package: 'pg-mcp' }, linear: { url: 'https://mcp.linear.app/mcp' } } })
    expect(uses).toEqual(['programs'])
    expect(serverTier(uses)).toBe('confined')
    expect(appUses('', undefined, { mcp: { linear: { url: 'https://mcp.linear.app/mcp' } } })).toEqual([])
  })
})

describe("what an app's packages name", () => {
  it('finds native code, builtins and install scripts in every package', () => {
    const root = packagesFolder({
      'pure/index.js': 'module.exports = (s) => s.trim(); if (process.env.DEBUG) {}',
      'native/build/Release/addon.node': '\0',
      'gyp/binding.gyp': '{}',
      '@scope/git/lib/run.mjs': "import { spawn } from 'node:child_process'",
      'reader/index.cjs': "const fs = require('fs')"
    })
    expect(scanPackages(root)).toEqual(['addons', 'commands', 'files'])
    expect(scanPackages(packagesFolder({ 'pure/index.js': 'module.exports = 1', 'pure/README.md': "require('child_process')" }))).toEqual([])
  })

  it('scans a packages folder once and keeps it in its .powers.json, its install scripts counted', () => {
    const root = packagesFolder({ 'reader/index.js': "require('node:fs')" }, ['sharp'])
    expect(packagesUse(root)).toEqual(['files', 'scripts'])
    expect(JSON.parse(readFileSync(join(root, '.powers.json'), 'utf8'))).toEqual({ scripts: ['sharp'], uses: ['files'] })
    writeFileSync(join(root, 'node_modules', 'reader', 'index.js'), "require('node:child_process')")
    expect(packagesUse(root)).toEqual(['files', 'scripts'])
    expect(appUses("require('left-pad')", root)).toEqual(['files', 'scripts'])
    expect(packagesUse(join(root, 'missing'))).toEqual([])
    expect(existsSync(join(root, 'missing'))).toBe(false)
  })
})

describe('the included apps', () => {
  for (const name of ['linear', 'jira', 'odoo', 'azure-devops', 'mail']) {
    it(`${name} runs confined`, async () => {
      const server = await buildServer(join(import.meta.dirname, '../../../../../resources/apps/vqa', name))
      expect(server).toBeDefined()
      expect(server!.packages).toBeUndefined()
      expect(appUses(server!.code)).toEqual([])
      expect(serverTier(appUses(server!.code))).toBe('confined')
    })
  }
})
