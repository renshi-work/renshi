import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { containedPath, isWindows } from '.'

describe('containedPath', () => {
  it('keeps a path inside its root and refuses one that leaves it (posix)', () => {
    const opts = { path: posix }
    expect(containedPath('/work/copy', 'src/a.ts', opts)).toBe('/work/copy/src/a.ts')
    expect(containedPath('/work/copy', 'src/../a.ts', opts)).toBe('/work/copy/a.ts')
    expect(containedPath('/work/copy', '../other/a.ts', opts)).toBeUndefined()
    expect(containedPath('/work/copy', '/etc/passwd', opts)).toBeUndefined()
    expect(containedPath('/work/copy', '..', opts)).toBeUndefined()
    // A name that only starts with two dots stays inside.
    expect(containedPath('/work/copy', '..notes.md', opts)).toBe('/work/copy/..notes.md')
    // A sibling whose name starts like the root's is outside.
    expect(containedPath('/work/copy', '../copy-2/a.ts', opts)).toBeUndefined()
  })

  it('takes the root itself only with allowRoot', () => {
    expect(containedPath('/work/copy', '', { path: posix })).toBeUndefined()
    expect(containedPath('/work/copy', '.', { path: posix, allowRoot: true })).toBe('/work/copy')
    expect(containedPath('/work/copy', 'a/..', { path: posix, allowRoot: false })).toBeUndefined()
  })

  it("follows Windows' rules: backslashes, another drive, case", () => {
    const opts = { path: win32 }
    expect(containedPath('C:\\work\\copy', 'src\\a.ts', opts)).toBe('C:\\work\\copy\\src\\a.ts')
    expect(containedPath('C:\\work\\copy', '..\\..\\Windows\\win.ini', opts)).toBeUndefined()
    expect(containedPath('C:\\work\\copy', 'a/../../x', opts)).toBeUndefined()
    expect(containedPath('C:\\work\\copy', 'D:\\work\\copy\\a.ts', opts)).toBeUndefined()
    // The file system is case-insensitive: the same folder in other case is inside, never a way out.
    expect(containedPath('C:\\Work\\Copy', 'c:\\work\\copy\\a.ts', opts)).toBe('c:\\work\\copy\\a.ts')
  })

  describe.skipIf(isWindows)('with real: links resolved', () => {
    let root: string
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'renshi-paths-'))
      mkdirSync(join(root, 'kept'))
      mkdirSync(join(root, 'outside'))
      writeFileSync(join(root, 'outside', 'secret.txt'), 'x')
      symlinkSync(join(root, 'outside'), join(root, 'kept', 'out'))
      symlinkSync(join(root, 'outside', 'secret.txt'), join(root, 'kept', 'secret.txt'))
    })
    afterEach(() => rmSync(root, { recursive: true, force: true }))

    it('refuses a link that leads out, which the plain check lets through', () => {
      const kept = join(root, 'kept')
      expect(containedPath(kept, 'secret.txt')).toBe(join(kept, 'secret.txt'))
      expect(containedPath(kept, 'secret.txt', { real: true })).toBeUndefined()
    })

    it('judges a file not written yet by its deepest existing folder', () => {
      const kept = join(root, 'kept')
      expect(containedPath(kept, 'new/deeper/file.md', { real: true })).toBe(join(kept, 'new', 'deeper', 'file.md'))
      expect(containedPath(kept, 'out/new.md', { real: true })).toBeUndefined()
    })

    it('takes the same folder reached through a link as inside', () => {
      symlinkSync(join(root, 'kept'), join(root, 'alias'))
      expect(containedPath(join(root, 'alias'), join(root, 'kept', 'a.md'), { real: true })).toBe(join(root, 'kept', 'a.md'))
      expect(containedPath(join(root, 'alias'), join(root, 'kept', 'a.md'))).toBeUndefined()
    })

    it('follows a link that points nowhere yet to where a write through it would land', () => {
      const kept = join(root, 'kept')
      symlinkSync(join(root, 'outside', 'later.md'), join(kept, 'dangling.md'))
      expect(containedPath(kept, 'dangling.md', { real: true })).toBeUndefined()
    })
  })
})
