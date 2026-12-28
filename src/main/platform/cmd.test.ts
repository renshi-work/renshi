import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as Platform from '.'

/**
 * How a Windows `.cmd` shim is spawned (`spawnable`): through cmd.exe with cross-spawn 8's escaping (`cmd.ts`), checked with the
 * vectors of its advisories. The platform is stubbed to win32 before the modules load, since both read it at import.
 */

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
let spawnable: typeof Platform.spawnable
let locateTool: typeof Platform.locateTool

beforeAll(async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  vi.resetModules()
  ;({ spawnable, locateTool } = await import('.'))
})
afterAll(() => {
  Object.defineProperty(process, 'platform', platform)
  vi.resetModules()
})

const NPM = 'C:\\Program Files\\nodejs\\npm.cmd'

/** The line cmd.exe runs: what is inside `/c "…"`. */
function line(args: string[], command = NPM) {
  const spawned = spawnable(command, args)
  expect(spawned.command).toMatch(/cmd\.exe$/i)
  expect(spawned.windowsVerbatimArguments).toBe(true)
  const c = spawned.args.indexOf('/c')
  expect(spawned.args.slice(0, c)).toEqual(expect.arrayContaining(['/d', '/v:off', '/s']))
  return spawned.args[c + 1].replace(/^"|"$/g, '')
}

describe('spawnable on Windows', () => {
  it('quotes the command, spaces in its path included', () => {
    expect(line([])).toBe(`"${NPM}"`)
  })

  it('keeps a quote-breaking argument one quoted argument, its & never a command separator', () => {
    // Quotes are doubled inside the quoted argument, so cmd.exe's quoting stays balanced in both parses of a batch file.
    expect(line(['" & calc & "'])).toBe(`"${NPM}" """ & calc & """`)
  })

  it('doubles backslashes before a quote, so the quote stays escaped', () => {
    expect(line(['x\\\\" --evil'])).toBe(`"${NPM}" "x\\\\\\\\"" --evil"`)
  })

  it('never expands a variable, even when one named VAR^ exists', () => {
    expect(line(['%PATH%'])).toBe(`"${NPM}" "%%cd:~,%PATH%%cd:~,%"`)
  })

  it('runs cmd.exe with delayed expansion off, so !X! stays as typed', () => {
    expect(line(['!X!'])).toBe(`"${NPM}" "!X!"`)
  })

  it('refuses a line break, which cmd.exe cannot escape and would end the line at', () => {
    expect(() => spawnable(NPM, ['first\nsecond'])).toThrow(TypeError)
    expect(() => spawnable(NPM, ['first\r'])).toThrow(TypeError)
  })

  it('refuses a path cmd.exe or the batch file would read otherwise: quotes, ^ or %', () => {
    for (const command of ['C:\\"Tools"\\npm.cmd', 'C:\\100%\\npm.cmd', 'C:\\a^b\\npm.cmd']) {
      expect(() => spawnable(command, [])).toThrow(TypeError)
    }
  })

  it('leaves an .exe as it is', () => {
    expect(spawnable('C:\\Tools\\codex.exe', ['--version'])).toEqual({ command: 'C:\\Tools\\codex.exe', args: ['--version'] })
  })
})

describe('locateTool on Windows', () => {
  it('passes over an install whose shim path cmd.exe cannot run, and takes the one that answers', async () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-cmd-'))
    try {
      const refused = join(root, '100%')
      const good = join(root, 'good')
      mkdirSync(refused)
      mkdirSync(good)
      writeFileSync(join(refused, 'dsh.cmd'), '@echo 9.0.0')
      // An .exe runs without cmd.exe; on this test's real OS a script with a shebang stands in for it.
      writeFileSync(join(good, 'dsh.exe'), '#!/bin/sh\necho 1.0.0\n')
      chmodSync(join(good, 'dsh.exe'), 0o755)
      vi.stubEnv('PATH', [refused, good].join(delimiter))
      vi.stubEnv('PATHEXT', '.EXE;.CMD')
      expect(await locateTool('deepseek')).toEqual({ path: join(good, 'dsh.exe') })
    } finally {
      vi.unstubAllEnvs()
      rmSync(root, { recursive: true, force: true })
    }
  })
})
