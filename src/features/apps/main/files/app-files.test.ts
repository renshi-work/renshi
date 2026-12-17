import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appFile, appFolderIn, existingAppFile, sessionFile, type AppFileRoots } from './app-files'

const linear = { kind: 'installation', installationId: 'linear-1' } as const
let root: string
let roots: AppFileRoots & { session: NonNullable<AppFileRoots['session']> }
const put = (path: string, text = 'x') => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  return path
}

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'renshi-app-files-')))
  const folder = join(root, 'project')
  const files = join(folder, '.renshi', 'sessions', 's1')
  roots = { data: join(root, 'app-data', 'linear-1', 'files'), session: { folder, files, app: appFolderIn(files, linear) } }
  put(join(roots.data, 'runs', 'a.png'))
  put(join(roots.session.app, 'shot.png'))
  put(join(folder, 'src', 'pay.ts'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe("an app's files", () => {
  it('finds one by its path in the data folder, or by the absolute path server.ts has', () => {
    const a = join(roots.data, 'runs', 'a.png')
    expect(appFile(roots, 'runs/a.png')).toBe(a)
    expect(appFile(roots, a)).toBe(a)
    expect(appFile(roots, join(roots.session.app, 'shot.png'))).toBe(join(roots.session.app, 'shot.png'))
    expect(() => existingAppFile(roots, 'runs/gone.png')).toThrow('There is no file')
    expect(() => existingAppFile(roots, 'runs')).toThrow('There is no file')
  })

  it("refuses the app's database, another app's data, another session's files and the session's own", () => {
    const others = [
      put(join(root, 'app-data', 'linear-1', 'data.sqlite')),
      put(join(root, 'app-data', 'jira-1', 'files', 'b.png')),
      put(join(roots.session.files, 'apps', 'jira-1', 'b.png')),
      put(join(roots.session.files, 'recordings', 'b.png')),
      put(join(root, 'project', '.renshi', 'sessions', 's2', 'apps', 'linear-1', 'b.png')),
      join(root, 'project', 'src', 'pay.ts'),
      '../data.sqlite',
      'runs/../../data.sqlite'
    ]
    for (const path of others) expect(() => appFile(roots, path), path).toThrow("not one of this app's files")
    // In a place with no session, none of a session's.
    expect(() => appFile({ data: roots.data }, join(roots.session.app, 'shot.png'))).toThrow()
  })

  it('refuses an address, nothing, and a NUL', () => {
    for (const path of ['renshi-app://abc.apps.renshi/files/t/a.png', 'file:///etc/hosts', 'data:image/png;base64,AA', 'blob:x']) expect(() => appFile(roots, path)).toThrow('not an address')
    for (const path of ['', ' ', 'a\0.png']) expect(() => appFile(roots, path)).toThrow('Give the path')
    expect(appFile(roots, 'run: 1/a.png')).toBe(join(roots.data, 'run: 1', 'a.png'))
  })

  it.skipIf(process.platform === 'win32')('follows no link out, of a file nor of its own folder', () => {
    const secret = put(join(root, 'secret.png'))
    symlinkSync(secret, join(roots.data, 'link.png'))
    symlinkSync(root, join(roots.data, 'up'))
    expect(() => appFile(roots, 'link.png')).toThrow()
    expect(() => appFile(roots, 'up/secret.png')).toThrow()
    // The session's agents can write in its files: the app's folder there may be a link.
    rmSync(roots.session.app, { recursive: true })
    symlinkSync(root, roots.session.app)
    expect(() => appFile(roots, join(roots.session.app, 'secret.png'))).toThrow()
  })

  it('gives Testing the batches Renshi kept before it took the tests over, and no other app', () => {
    const shot = put(join(roots.session.files, 'test-batches', 'b1', 'output', 'shot.png'))
    expect(() => appFile(roots, shot)).toThrow("not one of this app's files")
    const testing = { ...roots, session: { ...roots.session, kept: join(roots.session.files, 'test-batches') } }
    expect(appFile(testing, shot)).toBe(shot)
    expect(() => appFile(testing, join(roots.session.files, 'recordings', 'b.png'))).toThrow("not one of this app's files")
  })

  it('keeps a folder of its own in a session, by installation or preview', () => {
    expect(appFolderIn('/s', linear)).toBe(join('/s', 'apps', 'linear-1'))
    expect(appFolderIn('/s', { kind: 'artifact', sessionId: 's1', artifactId: '../x' })).toBe(join('/s', 'apps', 'preview-___x'))
  })
})

describe("a session's file, for its Files tab", () => {
  it("takes the code and the session's own files, relative to its folder", () => {
    const { session } = roots
    expect(sessionFile(session, 'src/pay.ts')).toEqual({ path: 'src/pay.ts', folder: false })
    expect(sessionFile(session, join(session.folder, 'src'))).toEqual({ path: 'src', folder: true })
    expect(sessionFile(session, join(session.app, 'shot.png'))).toEqual({ path: '.renshi/sessions/s1/apps/linear-1/shot.png', folder: false })
  })

  it("refuses another session's files, what is outside, and what is not there", () => {
    const { session } = roots
    const other = put(join(session.folder, '.renshi', 'sessions', 's2', 'out.log'))
    for (const path of [other, '../secret', join(root, 'app-data')]) expect(() => sessionFile(session, path), path).toThrow("not in this session's folder")
    expect(() => sessionFile(session, 'src/gone.ts')).toThrow('There is no file')
  })

  it.skipIf(process.platform === 'win32')('follows no link out', () => {
    put(join(root, 'secret.txt'))
    symlinkSync(root, join(roots.session.folder, 'up'))
    expect(() => sessionFile(roots.session, 'up/secret.txt')).toThrow()
  })
})
