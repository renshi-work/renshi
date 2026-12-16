import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installDeb, installedFromDeb, type CommandEnd } from './deb'

describe('installedFromDeb', () => {
  let resources: string
  beforeEach(() => void (resources = mkdtempSync(join(tmpdir(), 'renshi-deb-'))))
  afterEach(() => rmSync(resources, { recursive: true, force: true }))

  it('goes by the package-type file electron-builder writes', () => {
    expect(installedFromDeb(resources)).toBe(false)
    writeFileSync(join(resources, 'package-type'), 'deb\n')
    expect(installedFromDeb(resources)).toBe(true)
    writeFileSync(join(resources, 'package-type'), 'rpm')
    expect(installedFromDeb(resources)).toBe(false)
  })
})

describe('installDeb', () => {
  const ends = (code: number | null, stderr = '') => vi.fn(async (_command: string, _args: string[]): Promise<CommandEnd> => ({ code, stderr }))

  it('installs the file as root, asking once', async () => {
    const run = ends(0)
    expect(await installDeb('/cache/it’s here/Renshi.deb', run)).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
    const [command, args] = run.mock.calls[0]
    expect(command).toBe('pkexec')
    expect(args.slice(1, 3)).toEqual(['apt-get', 'install'])
    expect(args.at(-1)).toBe('/cache/it’s here/Renshi.deb')
  })

  it('is no error when the user closes the password dialog, and asks nothing more', async () => {
    const run = ends(126)
    expect(await installDeb('/cache/Renshi.deb', run)).toBe(false)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('says why it failed', async () => {
    await expect(installDeb('/r.deb', ends(127))).rejects.toThrow('did not allow it')
    await expect(installDeb('/r.deb', ends(null))).rejects.toThrow('did not allow it')
    await expect(installDeb('/r.deb', ends(100, 'W: a warning\nE: Could not get lock\n'))).rejects.toThrow(/^Could not get lock$/)
    await expect(installDeb('/r.deb', ends(1))).rejects.toThrow('apt-get stopped with code 1.')
  })
})
