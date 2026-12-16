import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { LEGACY_NAMES } from '../../../../shared/core/legacy-names'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', getAppPath: () => '/tmp/renshi-test', isPackaged: false, getVersion: () => '0' } }))

const apps = mkdtempSync(join(tmpdir(), 'renshi-apps-'))
process.env.RENSHI_APPS_DIR = apps
afterAll(() => rmSync(apps, { recursive: true, force: true }))
vi.mock('../host', () => ({ getSettings: () => ({ apps: [] }) }))

const { appDir, copyAppFiles, resolveUserAppsDir, discardDownload, downloadDir, keepVersion, promoteDownload, publishable, publishedFiles, recoverApps, sameFiles, stageDownload, writeFiles } = await import('./folders')

describe('resolveUserAppsDir', () => {
  const OLD = LEGACY_NAMES.slug
  it('is the override, under either name, else ~/renshi/apps, or the old apps folder while only that one exists', () => {
    const home = mkdtempSync(join(tmpdir(), 'renshi-home-'))
    expect(resolveUserAppsDir(home, { RENSHI_APPS_DIR: '/a', [`${LEGACY_NAMES.envPrefix}APPS_DIR`]: '/b' })).toBe('/a')
    expect(resolveUserAppsDir(home, { [`${LEGACY_NAMES.envPrefix}APPS_DIR`]: '/b' })).toBe('/b')
    expect(resolveUserAppsDir(home, {})).toBe(join(home, 'renshi', 'apps'))
    mkdirSync(join(home, OLD, 'apps'), { recursive: true })
    expect(resolveUserAppsDir(home, {})).toBe(join(home, OLD, 'apps'))
    mkdirSync(join(home, 'renshi', 'apps'), { recursive: true })
    expect(resolveUserAppsDir(home, {})).toBe(join(home, 'renshi', 'apps'))
    rmSync(home, { recursive: true, force: true })
  })
})

const gitignore = (path: string, text: string): [string, Buffer] => [path, Buffer.from(text)]

describe('publishable', () => {
  it('never lets out dot files, databases, private keys, packages or what the system leaves in folders', () => {
    const goes = publishable([])
    for (const path of ['.env', '.npmrc', 'config/.env.local', 'node_modules/react/index.js', 'data.sqlite', 'backup/data.db-wal', 'certs/server.pem', 'id_ed25519', 'Thumbs.db', 'credentials.json', 'prod.env']) {
      expect(goes(path), path).toBe(false)
    }
    for (const path of ['package.json', 'app.tsx', 'server.ts', 'schema.ts', 'README.md', 'icon.svg', '.gitignore', 'pages/issue.tsx']) expect(goes(path), path).toBe(true)
  })

  it("leaves out what the app's .gitignore files leave out, each in its own folder", () => {
    const goes = publishable([gitignore('.gitignore', 'dist/\n*.log\n'), gitignore('pages/.gitignore', 'draft.tsx\n')])
    expect(goes('dist/app.js')).toBe(false)
    expect(goes('debug.log')).toBe(false)
    expect(goes('pages/draft.tsx')).toBe(false)
    expect(goes('draft.tsx')).toBe(true)
    expect(goes('pages/issue.tsx')).toBe(true)
  })

  it('always publishes its manifest, its migrations and its license, whatever .gitignore says', () => {
    const goes = publishable([gitignore('.gitignore', 'package.json\ndrizzle/\nLICENSE*\nNOTICE\n')])
    for (const path of ['LICENSE', 'LICENSE.md', 'NOTICE']) expect(goes(path), path).toBe(true)
    expect(goes('pages/LICENSE')).toBe(false)
    expect(goes('package.json')).toBe(true)
    expect(goes('drizzle/20261203174113_init/migration.sql')).toBe(true)
  })

  it('never publishes the manifests of older apps', () => {
    expect(publishable([])('vqa-app.json')).toBe(false)
  })
})

describe('publishedFiles', () => {
  it('publishes the app under the name given, leaving the rest of its manifest and dropping its local id', () => {
    const dir = mkdtempSync(join(tmpdir(), 'renshi-named-'))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'my-features', renshi: { id: 'user/my-features', name: 'My features', icon: 'icon.svg' } }))
    writeFileSync(join(dir, 'app.tsx'), 'export default () => null')
    const manifest = (files: Map<string, Buffer>) => JSON.parse(String(files.get('package.json'))) as { name: string; version?: string; renshi: Record<string, unknown> }
    const named = manifest(publishedFiles(dir, { version: '1.0.0', name: 'ADO' }))
    expect(named).toEqual({ name: 'my-features', version: '1.0.0', renshi: { name: 'ADO', icon: 'icon.svg' } })
    expect(manifest(publishedFiles(dir)).renshi.name).toBe('My features')
    rmSync(dir, { recursive: true, force: true })
  })

  it("carries `renshi.system` only as Renshi says (the user's Allow, or false: none), never as the agent wrote it, and two apps differing only there are the same", () => {
    const dir = mkdtempSync(join(tmpdir(), 'renshi-system-'))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'git-app', renshi: { name: 'Git app', system: true } }))
    writeFileSync(join(dir, 'app.tsx'), 'export default () => null')
    const renshi = (files: Map<string, Buffer>) => (JSON.parse(String(files.get('package.json'))) as { renshi: Record<string, unknown> }).renshi
    expect(renshi(publishedFiles(dir, { system: false }))).toEqual({ name: 'Git app' })
    expect(renshi(publishedFiles(dir, { system: true }))).toEqual({ name: 'Git app', system: true })
    expect(renshi(publishedFiles(dir))).toEqual({ name: 'Git app', system: true })
    expect(sameFiles(publishedFiles(dir, { system: false }), publishedFiles(dir, { system: true }))).toBe(true)

    const installed = join(apps, 'you', 'git-app')
    const read = () => (JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) as { renshi: Record<string, unknown> }).renshi
    // Installed from a preview the user did not allow: said so (it runs as its preview did), never published.
    copyAppFiles(dir, installed, 'you/git-app', { system: false })
    expect(read()).toEqual({ name: 'Git app', id: 'you/git-app', system: false })
    expect(renshi(publishedFiles(installed))).toEqual({ name: 'Git app' })
    copyAppFiles(installed, join(apps, 'you', 'git-copy'), 'you/git-copy')
    expect((JSON.parse(readFileSync(join(apps, 'you', 'git-copy', 'package.json'), 'utf8')) as { renshi: Record<string, unknown> }).renshi.system).toBe(false)
    copyAppFiles(dir, installed, 'you/git-app', { system: true })
    expect(read()).toEqual({ name: 'Git app', id: 'you/git-app', system: true })
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('a copy of an app', () => {
  const pkg = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, unknown>
  const published = (files: Map<string, Buffer>) => JSON.parse(String(files.get('package.json'))) as Record<string, unknown>
  const included = join(__dirname, '../../../../../resources/apps/vqa')

  it.each(readdirSync(included))('of %s keeps its license and notice, says where it comes from, and is shared as such', (name) => {
    const from = join(included, name)
    const own = join(apps, 'you', name)
    copyAppFiles(from, own, `you/${name}`, { copyOf: `vqa/${name}` })
    expect(pkg(own)).toMatchObject({ license: 'Apache-2.0', basedOn: { app: `vqa/${name}`, author: 'Neocap SRL' } })
    expect(pkg(own)).not.toHaveProperty('author')

    const files = publishedFiles(own, { version: '1.0.0', author: 'Ann' })
    expect(String(files.get('LICENSE'))).toBe(readFileSync(join(__dirname, '../../../../../LICENSE'), 'utf8'))
    expect(String(files.get('NOTICE'))).toContain('Copyright 2026 Neocap SRL')
    expect(published(files)).toMatchObject({ author: 'Ann', basedOn: { app: `vqa/${name}`, author: 'Neocap SRL' } })
    // The copy itself is no change to the app: a session that was editing it has nothing to bring back.
    expect(sameFiles(publishedFiles(from), publishedFiles(own))).toBe(true)
  })

  it('of a copy keeps the whole line, and an update of it from its session too', () => {
    const shared = mkdtempSync(join(tmpdir(), 'renshi-shared-'))
    writeFileSync(join(shared, 'package.json'), JSON.stringify({ name: 'triage', author: 'Ann', basedOn: { app: 'vqa/jira', author: 'Neocap SRL' }, renshi: { id: 'ann.apps/triage', name: 'Triage' } }))
    const own = join(apps, 'you', 'triage')
    const line = { app: 'ann.apps/triage', author: 'Ann', basedOn: { app: 'vqa/jira', author: 'Neocap SRL' } }
    copyAppFiles(shared, own, 'you/triage', { copyOf: 'ann.apps/triage' })
    expect(pkg(own).basedOn).toEqual(line)

    const session = mkdtempSync(join(tmpdir(), 'renshi-edit-'))
    writeFiles(publishedFiles(own), session)
    copyAppFiles(session, own, 'you/triage', { system: false })
    expect(pkg(own).basedOn).toEqual(line)
    for (const dir of [shared, session]) rmSync(dir, { recursive: true, force: true })
  })
})

describe('keepVersion', () => {
  it('copies a version once: a launch finds `.version` and copies nothing; another version replaces it', () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-kept-'))
    const app = join(root, 'linear')
    const kept = join(root, 'data', 'app')
    mkdirSync(join(root, 'data'))
    mkdirSync(app)
    writeFileSync(join(app, 'app.tsx'), 'v1')
    expect(keepVersion(app, kept, 'v1')).toBe(true)
    expect(readFileSync(join(kept, 'app.tsx'), 'utf8')).toBe('v1')
    writeFileSync(join(kept, 'left'), '')
    expect(keepVersion(app, kept, 'v1')).toBe(false)
    expect(existsSync(join(kept, 'left'))).toBe(true)
    writeFileSync(join(app, 'app.tsx'), 'v2')
    expect(keepVersion(app, kept, 'v2')).toBe(true)
    expect(readFileSync(join(kept, 'app.tsx'), 'utf8')).toBe('v2')
    expect(existsSync(join(kept, 'left'))).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })
})

describe('a shared app downloaded for Install', () => {
  const APP = 'acme.apps/triage'
  const files = () => new Map([['package.json', Buffer.from(JSON.stringify({ name: 'triage', renshi: { name: 'Triage' } }))], ['app.tsx', Buffer.from('export default () => null')]])

  it('waits apart from the apps until an installation takes it; a refused or cancelled one leaves nothing', () => {
    const refused = stageDownload(APP, files(), '1.0.0', undefined)
    expect(existsSync(join(downloadDir(APP, refused), 'app.tsx'))).toBe(true)
    expect(existsSync(appDir(APP))).toBe(false)
    discardDownload(refused)
    expect(() => downloadDir(APP, refused)).toThrow()
    expect(existsSync(appDir(APP))).toBe(false)

    const taken = stageDownload(APP, files(), '1.0.0', undefined)
    promoteDownload(APP, taken)
    expect(readFileSync(join(appDir(APP), 'app.tsx'), 'utf8')).toBe('export default () => null')
    expect(() => downloadDir(APP, taken)).toThrow()
  })

  it("is only another app's with its own token, and only by name", () => {
    const token = stageDownload(APP, files(), '1.0.0', undefined)
    expect(() => downloadDir('acme.apps/other', token)).toThrow()
    expect(() => downloadDir(APP, '../triage')).toThrow()
    discardDownload(token)
  })

  it('left over from a quit, is gone at the next launch', () => {
    const token = stageDownload(APP, files(), '1.0.0', undefined)
    const dir = downloadDir(APP, token)
    recoverApps()
    expect(existsSync(dir)).toBe(false)
  })
})
