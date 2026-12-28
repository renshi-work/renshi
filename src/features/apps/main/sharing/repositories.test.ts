import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'renshi-repos-'))
// Never the user's gh sign-in: the repositories here are local folders reached by file:// addresses.
process.env.GH_CONFIG_DIR = join(root, 'gh')
vi.mock('electron', () => ({ app: { getPath: () => root, getAppPath: () => root, isPackaged: false, getVersion: () => '0' } }))
vi.mock('../host', () => ({ getSettings: () => ({ apps: [] }) }))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const { fetchRepository, isOneAppRepository, parseAddress, pushVersion, readApps, readFiles, ROOT_APP, takenNames } = await import('./repositories')

let count = 0
/** An empty bare repository, as GitHub makes one, and its address. */
function emptyRepository() {
  const dir = join(root, `remote-${++count}`)
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', dir])
  return parseAddress(`file://${dir}`)!
}

const files = () =>
  new Map([
    ['package.json', Buffer.from(JSON.stringify({ name: 'ado', version: '1.0.0', renshi: { name: 'ADO' } }))],
    ['app.tsx', Buffer.from('export default () => null')]
  ])

const publish = async (address: ReturnType<typeof emptyRepository>, slug: string, version = '1.0.0') => {
  const branch = await fetchRepository(address)
  return pushVersion(address, branch, { slug, version, files: files(), news: 'First version', title: 'Share ADO', user: 'Test' })
}

const tree = (address: ReturnType<typeof emptyRepository>) =>
  execFileSync('git', ['--git-dir', address.url.slice('file://'.length), 'ls-tree', '--name-only', 'main'], { encoding: 'utf8' }).trim().split('\n')

describe('an app shared into an empty repository', () => {
  it('as `ROOT_APP`, is the whole repository: its files at the root, no folder, no room for another', async () => {
    const address = emptyRepository()
    await publish(address, ROOT_APP)
    expect(tree(address).sort()).toEqual(['app.tsx', 'package.json'])
    await fetchRepository(address)
    const apps = await readApps(address.id)
    expect(apps.map((a) => [a.slug, a.manifest.name, a.version])).toEqual([[ROOT_APP, 'ADO', '1.0.0']])
    expect(await takenNames(address.id)).toBeUndefined()
    expect(await isOneAppRepository(address.id)).toBe(true)
    expect([...(await readFiles(address.id, ROOT_APP)).keys()].sort()).toEqual(['app.tsx', 'package.json'])
  })

  it('stays at the root for its next versions', async () => {
    const address = emptyRepository()
    await publish(address, ROOT_APP)
    await publish(address, ROOT_APP, '1.1.0')
    expect(tree(address).sort()).toEqual(['app.tsx', 'package.json'])
    await fetchRepository(address)
    expect((await readApps(address.id)).map((a) => [a.slug, a.version])).toEqual([[ROOT_APP, '1.1.0']])
  })

  it('under a folder name, still takes that folder: the repository keeps room for others', async () => {
    const address = emptyRepository()
    await publish(address, 'ado')
    expect(tree(address)).toEqual(['ado'])
    await fetchRepository(address)
    expect((await readApps(address.id)).map((a) => a.slug)).toEqual(['ado'])
    expect(await takenNames(address.id)).toEqual(new Set(['ado']))
    expect(await isOneAppRepository(address.id)).toBe(false)
  })
})

describe('a license file', () => {
  const withLicense = () => new Map([...files(), ['LICENSE', Buffer.from('MIT License')]])

  it('at the root of a one-app repository is the app’s', async () => {
    const address = emptyRepository()
    const branch = await fetchRepository(address)
    await pushVersion(address, branch, { slug: ROOT_APP, version: '1.0.0', files: withLicense(), news: 'First version', title: 'Share ADO', user: 'Test' })
    await fetchRepository(address)
    expect((await readApps(address.id)).map((a) => a.licenseFile)).toEqual([true])
  })

  it('in an app’s own folder of a repository of several apps is that app’s', async () => {
    const address = emptyRepository()
    const branch = await fetchRepository(address)
    await pushVersion(address, branch, { slug: 'ado', version: '1.0.0', files: withLicense(), news: 'First version', title: 'Share ADO', user: 'Test' })
    await fetchRepository(address)
    expect(tree(address)).toEqual(['ado'])
    expect((await readApps(address.id)).map((a) => [a.slug, a.licenseFile])).toEqual([['ado', true]])
  })

  it('at the root of a repository of several apps is not in any app’s folder', async () => {
    const address = emptyRepository()
    await publish(address, 'ado')
    // Somebody adds a LICENSE beside the apps' folders, by hand.
    const work = join(root, `work-${count}`)
    execFileSync('git', ['clone', '-q', address.url, work])
    execFileSync('git', ['-C', work, 'config', 'user.name', 'Test'])
    execFileSync('git', ['-C', work, 'config', 'user.email', 'test@example.com'])
    writeFileSync(join(work, 'LICENSE'), 'MIT License')
    execFileSync('git', ['-C', work, 'add', 'LICENSE'])
    execFileSync('git', ['-C', work, 'commit', '-q', '-m', 'License'])
    execFileSync('git', ['-C', work, 'push', '-q', 'origin', 'HEAD:main'])
    await fetchRepository(address)
    const apps = await readApps(address.id)
    expect(apps.map((a) => [a.slug, a.licenseFile])).toEqual([['ado', undefined]])
  })
})

describe('a push the host refuses', () => {
  it('reads as the host’s refusal, its words kept whole', async () => {
    const { hostRefusal } = await import('./problems')
    const address = emptyRepository()
    const hook = join(address.url.slice('file://'.length), 'hooks', 'pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho "GH006: Protected branch update failed for refs/heads/main." >&2\nexit 1\n', { mode: 0o755 })
    const err = await publish(address, 'ado').then(
      () => undefined,
      (e: unknown) => e
    )
    expect(err).toBeInstanceOf(Error)
    const refused = hostRefusal(err, address)
    expect(refused.message).toMatch(/does not take changes straight to its main branch/)
    expect(refused.details).toContain('GH006: Protected branch update failed for refs/heads/main.')
  })
})
