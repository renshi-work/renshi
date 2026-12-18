import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { lastWords, programFile } from './program'

const root = mkdtempSync(join(tmpdir(), 'renshi-bin-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
let n = 0
function modules(name: string, bin: unknown, files: Record<string, string> = { 'cli.js': '' }) {
  const dir = join(root, String(++n))
  for (const [path, text] of Object.entries({ 'package.json': JSON.stringify({ name, bin }), ...files })) {
    mkdirSync(dirname(join(dir, name, path)), { recursive: true })
    writeFileSync(join(dir, name, path), text)
  }
  return dir
}

describe("a package's program", () => {
  it('is the one named, else the only one, else the one named as the package', () => {
    const files = { 'cli.js': '', 'other.mjs': '' }
    expect(programFile(modules('pg-mcp', './cli.js'), { package: 'pg-mcp' })).toMatch(/cli\.js$/)
    expect(programFile(modules('@acme/mcp', { 'acme-mcp': 'cli.js' }), { package: '@acme/mcp' })).toMatch(/cli\.js$/)
    expect(programFile(modules('@acme/mcp', { mcp: 'cli.js', setup: 'other.mjs' }, files), { package: '@acme/mcp' })).toMatch(/cli\.js$/)
    expect(programFile(modules('@acme/mcp', { mcp: 'cli.js', setup: 'other.mjs' }, files), { package: '@acme/mcp', bin: 'setup' })).toMatch(/other\.mjs$/)
  })

  it('says what is wrong otherwise', () => {
    const several = modules('pg', { a: 'cli.js', b: 'cli.js' })
    expect(() => programFile(several, { package: 'pg' })).toThrow('The package pg has several programs (a, b): say which in "bin".')
    expect(() => programFile(several, { package: 'pg', bin: 'c' })).toThrow('The package pg has no program "c": it has a, b.')
    expect(() => programFile(several, { package: 'absent' })).toThrow('is not installed')
    expect(() => programFile(modules('lib', undefined), { package: 'lib' })).toThrow('has no program to run')
    expect(() => programFile(modules('lib', 'gone.js'), { package: 'lib' })).toThrow('does not have the file')
  })

  it('is a Node program of the package itself', () => {
    expect(programFile(modules('x', 'cli', { cli: '#!/usr/bin/env node\n' }), { package: 'x' })).toMatch(/cli$/)
    expect(() => programFile(modules('x', 'cli', { cli: '#!/bin/sh\n' }), { package: 'x' })).toThrow('not a Node program')
    expect(() => programFile(modules('x', '../../outside.js'), { package: 'x' })).toThrow()
    const linked = modules('x', 'cli.js', {})
    writeFileSync(join(root, 'outside.js'), '')
    symlinkSync(join(root, 'outside.js'), join(linked, 'x', 'cli.js'))
    expect(() => programFile(linked, { package: 'x' })).toThrow('outside its package')
  })
})

describe('the last words of a program', () => {
  it("are its last error's message, without the stack around it", () => {
    const thrown = "/a/cli.js:3\nthrow new Error('DATABASE_URL is not set')\n^\n\nError: DATABASE_URL is not set\n    at Object.<anonymous> (/a/cli.js:3:7)\n    at node:internal/main/run_main_module:33:47 {\n  code: 'E_ENV',\n}\n\nNode.js v24.1.0\n"
    expect(lastWords(thrown)).toBe('DATABASE_URL is not set')
    expect(lastWords('Error [ERR_MODULE_NOT_FOUND]: Cannot find package "x"\n    at y\n')).toBe('Cannot find package "x"')
    expect(lastWords('TypeError: a is not a function\n    at y\n')).toBe('TypeError: a is not a function')
  })

  it('are its last line when it names no error, and nothing when it said nothing', () => {
    expect(lastWords('Starting…\n\u001b[31mmissing --project\u001b[0m\n')).toBe('missing --project')
    expect(lastWords('\n')).toBeUndefined()
  })
})
