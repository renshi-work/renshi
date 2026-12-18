import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const at = vi.hoisted(() => ({ root: '' }))
vi.mock('../electron', () => ({ userData: () => join(at.root, 'user-data'), homeDir: () => at.root, includedAppsDir: () => at.root }))

const { configureApps } = await import('../host')
const { appSessionFilesDir, locateSessionFile, readPageFile, servePageFile, setFrameFiles, showPageFile } = await import('./page-files')

const linear = { kind: 'installation', installationId: 'linear-1' } as const
const key = 'installation:linear-1'
const shown: string[] = []
let data: string
beforeAll(() => {
  at.root = realpathSync.native(mkdtempSync(join(tmpdir(), 'renshi-page-files-')))
  data = join(at.root, 'user-data', 'app-data', 'linear-1', 'files')
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'shot.png'), '0123456789')
  writeFileSync(join(data, 'out.log'), 'ok\n')
  writeFileSync(join(data, 'page.html'), '<script>')
  writeFileSync(join(data, 'logo.svg'), '<svg/>')
  const folder = join(at.root, 'project')
  configureApps({
    settings: () => ({ apps: [] }),
    sessionFolders: (id: string) => (id === 's1' || id === 's2' ? { folder, files: join(folder, '.renshi', 'sessions', id) } : undefined),
    showInFolder: (path: string) => void shown.push(path)
  } as never)
})
afterAll(() => rmSync(at.root, { recursive: true, force: true }))

const get = (token: string, path: string, headers: Record<string, string> = {}, of = key) => servePageFile(of, token, path, new Request('renshi-app://x/files', { headers }))

describe('fileUrl', () => {
  it('serves a picture whole or by range, never kept, and nothing that renders or runs', async () => {
    setFrameFiles('t1', { source: linear })
    const whole = await get('t1', 'shot.png')
    expect(whole.status).toBe(200)
    expect(Object.fromEntries(whole.headers)).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox" })
    const part = await get('t1', 'shot.png', { range: 'bytes=2-4' })
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 2-4/10', '234'])
    for (const path of ['page.html', 'logo.svg', 'out.log']) expect((await get('t1', path)).status, path).toBe(403)
    for (const path of ['gone.png', '../data.sqlite', '/etc/hosts']) expect((await get('t1', path)).status, path).toBe(404)
  })

  it("shows a session's pictures to the frame in that session only, and to no other app", async () => {
    const dir = appSessionFilesDir('s1', linear)
    writeFileSync(join(dir, 'run.png'), 'x')
    setFrameFiles('in-s1', { source: linear, sessionId: 's1' })
    setFrameFiles('in-s2', { source: linear, sessionId: 's2' })
    expect((await get('in-s1', join(dir, 'run.png'))).status).toBe(200)
    expect((await get('in-s2', join(dir, 'run.png'))).status).toBe(404)
    expect((await get('in-s1', 'shot.png', {}, 'installation:jira-1')).status).toBe(404)
    expect(() => appSessionFilesDir('gone', linear)).toThrow('no longer exists')
  })

  it('waits a moment for a frame main has not heard of yet, and forgets one that is gone', async () => {
    const asked = get('late', 'shot.png')
    setTimeout(() => setFrameFiles('late', { source: linear }), 20)
    expect((await asked).status).toBe(200)
    setFrameFiles('late', null)
    expect((await get('late', 'shot.png')).status).toBe(404)
  })
})

describe('readFile, showInFiles, showInFolder', () => {
  it('reads text, and says why another file is not read', async () => {
    expect(await readPageFile({ source: linear }, 'out.log')).toBe('ok\n')
    writeFileSync(join(data, 'big.log'), 'x'.repeat(1024 * 1024 + 1))
    writeFileSync(join(data, 'trace.zip'), Buffer.from([80, 75, 0, 0]))
    await expect(readPageFile({ source: linear }, 'big.log')).rejects.toThrow('over 1 MB')
    await expect(readPageFile({ source: linear }, 'trace.zip')).rejects.toThrow('not text')
    await expect(readPageFile({ source: linear }, '../data.sqlite')).rejects.toThrow("not one of this app's files")
  })

  it("finds a file of the page's session, and refuses a place without one", () => {
    const dir = appSessionFilesDir('s1', linear)
    writeFileSync(join(dir, 'run.log'), 'x')
    expect(locateSessionFile({ source: linear, sessionId: 's1' }, join(dir, 'run.log'))).toEqual({ path: '.renshi/sessions/s1/apps/linear-1/run.log', folder: false })
    expect(() => locateSessionFile({ source: linear, sessionId: 's1' }, dir)).toThrow('showInFolder()')
    expect(() => locateSessionFile({ source: linear }, 'a.ts')).toThrow('shown in a session')
  })

  it("shows the app's files and its session's, nothing else", () => {
    showPageFile({ source: linear }, 'out.log')
    expect(shown.pop()).toBe(join(data, 'out.log'))
    showPageFile({ source: linear }, data)
    expect(shown.pop()).toBe(data)
    expect(() => showPageFile({ source: linear }, 'gone')).toThrow('not there any more')
    const dir = appSessionFilesDir('s1', linear)
    showPageFile({ source: linear, sessionId: 's1' }, dir)
    expect(shown.pop()).toBe(dir)
    expect(() => showPageFile({ source: linear, sessionId: 's1' }, '/etc/hosts')).toThrow("not one of this app's files")
    expect(shown).toEqual([])
  })
})
