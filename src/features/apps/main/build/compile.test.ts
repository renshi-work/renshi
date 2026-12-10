import { mkdtempSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type * as Rolldown from 'rolldown'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getAppPath: () => tmpdir(), isPackaged: false } }))
// Each Rolldown run is counted: a build kept from before runs none.
const bundled = vi.hoisted(() => ({ runs: 0 }))
vi.mock('rolldown', async (actual) => {
  const real = await actual<typeof Rolldown>()
  return {
    ...real,
    rolldown: (...args: Parameters<typeof real.rolldown>) => {
      bundled.runs++
      return real.rolldown(...args)
    }
  }
})

const { appFingerprint, buildApp, buildServer, iconData } = await import('./compile')

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
beforeEach(() => (bundled.runs = 0))

function app(files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'renshi-build-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', renshi: { name: 'Probe' } }))
  writeFileSync(join(dir, 'app.tsx'), 'export default function Probe() { return <p className="p-2">Probe</p> }\n')
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}

/** A file written again, its time moved so the change shows even within the same millisecond. */
function touch(path: string, text: string) {
  writeFileSync(path, text)
  const later = new Date(Date.now() + 5_000)
  utimesSync(path, later, later)
}

describe('builds are kept while the files stay the same', () => {
  it('a second build of the same files runs no bundler; an edit or a deleted file does', async () => {
    const dir = app({ 'extra.ts': 'export const x = 1\n' })
    const first = await buildApp(dir)
    expect(first.build.error).toBeUndefined()
    expect(bundled.runs).toBe(1)

    bundled.runs = 0
    expect(await buildApp(dir)).toBe(first)
    expect(bundled.runs).toBe(0)

    touch(join(dir, 'app.tsx'), 'export default function Probe() { return <p className="p-4">Changed</p> }\n')
    const edited = await buildApp(dir)
    expect(bundled.runs).toBe(1)
    expect(edited.build.bundle).toContain('Changed')

    bundled.runs = 0
    unlinkSync(join(dir, 'extra.ts'))
    await buildApp(dir)
    expect(bundled.runs).toBe(1)
  }, 60_000)

  it('a build that fails is tried again', async () => {
    const dir = app()
    writeFileSync(join(dir, 'app.tsx'), "import missing from './missing'\nexport default missing\n")
    expect((await buildApp(dir)).build.error).toBeTruthy()
    bundled.runs = 0
    await buildApp(dir)
    expect(bundled.runs).toBe(1)
  }, 60_000)
})

describe('too many files', () => {
  it('names the limit that was passed: 300 source files to build, 1200 files to fingerprint', async () => {
    const many = (n: number, ext: string) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}.${ext}`, '']))
    expect((await buildApp(app(many(301, 'ts')))).build.error).toContain('More than 300 source files')
    expect(() => appFingerprint(app(many(1201, 'png')))).toThrow('More than 1200 ')
  })
})

describe("a key's check builds only server.ts", () => {
  const SERVER = 'export async function checkKey() { return { ok: true } }\n'

  it('bundles it alone, once, and none when the app has no server.ts', async () => {
    const dir = app({ 'server.ts': SERVER })
    const server = await buildServer(dir)
    expect(server?.code).toContain('checkKey')
    expect(bundled.runs).toBe(1)
    await buildServer(dir)
    expect(bundled.runs).toBe(1)
    expect(await buildServer(app())).toBeUndefined()
  }, 60_000)

  it("takes the full build's when there is one", async () => {
    const dir = app({ 'server.ts': SERVER })
    const { server } = await buildApp(dir)
    bundled.runs = 0
    expect(await buildServer(dir)).toBe(server)
    expect(bundled.runs).toBe(0)
  }, 60_000)
})

describe("an app's build reads only its own folder and its packages", () => {
  const OUTSIDE = "is outside the app's folder: an app imports only its own files and its packages"
  /** A folder beside the app's, holding what no app may read. */
  function secrets() {
    const dir = mkdtempSync(join(tmpdir(), 'renshi-secrets-'))
    dirs.push(dir)
    writeFileSync(join(dir, 'secret.json'), '{ "token": "outside-secret" }\n')
    writeFileSync(join(dir, 'secret.css'), '.outside-secret { color: red }\n')
    writeFileSync(join(dir, 'icon.svg'), '<svg id="outside-secret"/>')
    return dir
  }
  const PAGE = 'export default function Probe() { return <p>{JSON.stringify(data)}</p> }\n'

  it('refuses an absolute import of a file outside', async () => {
    const outside = secrets()
    const { build } = await buildApp(app({ 'app.tsx': `import data from ${JSON.stringify(join(outside, 'secret.json'))}\n${PAGE}` }))
    expect(build.error).toContain(OUTSIDE)
    expect(build.bundle).toBeUndefined()
  }, 60_000)

  it('refuses a CSS file outside, however it is named', async () => {
    const outside = secrets()
    for (const file of ['secret.css', 'secret.json?.css']) {
      const { build } = await buildApp(app({ 'app.tsx': `import ${JSON.stringify(join(outside, file))}\nconst data = 1\n${PAGE}` }))
      expect(build.error).toContain(OUTSIDE)
      expect(build.css ?? '').not.toContain('outside-secret')
    }
  }, 60_000)

  it("refuses a file outside imported by server.ts, in the full build and in a key's check", async () => {
    const outside = secrets()
    // The app's folder and this one are both in the temporary folder.
    const dir = app({ 'server.ts': `import data from '../${basename(outside)}/secret.json'\nexport const token = data.token\n` })
    const { build } = await buildApp(dir)
    expect(build.error).toContain(OUTSIDE)
    await expect(buildServer(dir)).rejects.toThrow(OUTSIDE)
  }, 60_000)

  it('refuses a link in the folder that leads out, imported or as the icon', async () => {
    const outside = secrets()
    const linked = app({ 'app.tsx': `import data from './data.json'\n${PAGE}` })
    symlinkSync(join(outside, 'secret.json'), join(linked, 'data.json'))
    const imported = await buildApp(linked)
    expect(imported.build.error).toContain(OUTSIDE)
    expect(imported.build.bundle).toBeUndefined()

    const icon = app()
    writeFileSync(join(icon, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', renshi: { name: 'Probe', icon: 'icon.svg' } }))
    symlinkSync(join(outside, 'icon.svg'), join(icon, 'icon.svg'))
    expect(iconData(icon, 'icon.svg')).toBeUndefined()
    expect((await buildApp(icon)).build.error).toContain(OUTSIDE)
  }, 60_000)

  it('builds an app reading its own files, through a link that stays inside too', async () => {
    const dir = app({ 'data.json': '{ "token": "own-data" }\n', 'own.css': '.own-style { color: red }\n' })
    symlinkSync(join(dir, 'data.json'), join(dir, 'same.json'))
    writeFileSync(join(dir, 'app.tsx'), `import './own.css'\nimport data from './same.json'\n${PAGE}`)
    const { build } = await buildApp(dir)
    expect(build.error).toBeUndefined()
    expect(build.bundle).toContain('own-data')
    expect(build.css).toContain('own-style')
  }, 60_000)
})

describe('an app written before the rename', () => {
  it('builds with its manifest in `vqa` and its `@vqa/…` imports left to the host', async () => {
    const dir = app({ 'app.tsx': "import { Button } from '@vqa/ui'\nexport default function Probe() { return <Button>Old</Button> }\n" })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', vqa: { name: 'Old probe' } }))
    const { build } = await buildApp(dir)
    expect(build.error).toBeUndefined()
    expect(build.bundle).toContain('@vqa/ui')
  })
})
