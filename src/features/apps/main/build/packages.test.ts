import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { appPackages, dependencySpecProblem, fetchPackages, linkLeaving, lockProblem, runPackageScripts, scriptedPackages, scriptsToRun } from './packages'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.dir } }))

const dirs: string[] = []
const temp = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  dirs.push(dir)
  return dir
}
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

describe("an app's package.json dependencies", () => {
  it('takes registry versions: a version, a range, a tag or an npm: alias of one', () => {
    for (const spec of ['1.2.3', '^7.0.0', '~1.2', '>=1 <2', '>= 1.0.0 < 2', '1.x', '*', '', 'latest', 'next', 'v6-lts', '1.0.0 - 2.0.0', '^1 || ^2', '1.0.0-beta.1', 'npm:fuse.js@^7', 'npm:@scope/pkg@1', 'npm:pkg', 'npm:pkg@latest'])
      expect(dependencySpecProblem('fuse.js', spec), spec).toBeUndefined()
    expect(dependencySpecProblem('@scope/pkg', '^1')).toBeUndefined()
    expect(dependencySpecProblem('JSONStream', '^1')).toBeUndefined()
  })

  it('refuses files, links, git, URLs and workspaces in a sentence naming the package', () => {
    for (const spec of [
      'file:../x',
      '../x',
      './x',
      '/abs/x',
      '~/x',
      'C:\\x',
      'x.tgz',
      '1.0.0-a.tgz',
      'link:../x',
      'workspace:*',
      'git+https://github.com/a/b.git',
      'git://github.com/a/b.git',
      'git+ssh://git@github.com/a/b.git#sha',
      'github:a/b',
      'gitlab:a/b',
      'a/b',
      'a/b#v1',
      'https://example.com/x.tgz',
      'http://example.com/x.tgz',
      'npm:a@file:../x',
      'npm:a@github:x/y',
      'npm:../x',
      '^1 || file:../x'
    ])
      expect(dependencySpecProblem('fuse.js', spec), spec).toBe(
        `package.json lists fuse.js as "${spec}": an app's packages come only from the npm registry (a version, a range or a tag, such as "^1.2.0").`
      )
  })

  it('refuses a name npm would not publish', () => {
    for (const name of ['../evil', 'a b', '.hidden', '@scope', '@scope/../x', ''])
      expect(dependencySpecProblem(name, '^1'), name).toMatch(/is not an npm package name/)
  })
})

describe("an app's packages (appPackages)", () => {
  /** An app folder listing `dependencies`, and Renshi's data folder for it. */
  function app(dependencies: Record<string, string>) {
    userData.dir = temp('renshi-userdata-')
    const dir = temp('renshi-app-')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', dependencies }))
    return dir
  }
  const folder = (deps: Record<string, string>) =>
    join(userData.dir, 'app-packages', createHash('sha256').update(JSON.stringify(deps)).digest('hex').slice(0, 16))

  it('refuses a spec that is not a registry version before npm runs', async () => {
    const dir = app({ 'fuse.js': 'github:krisk/Fuse#v7.0.0' })
    await expect(appPackages(dir)).rejects.toThrow('package.json lists fuse.js as "github:krisk/Fuse#v7.0.0"')
    expect(existsSync(join(userData.dir, 'app-packages'))).toBe(false)
  })

  it('records the scripts of a folder installed before they were recorded (they ran then), without npm', async () => {
    const deps = { 'better-sqlite3': '^11.0.0' }
    const dir = app(deps)
    const root = folder(deps)
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, '.installed'), '')
    writeFileSync(
      join(root, 'node_modules', '.package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/better-sqlite3': { version: '11.0.0', hasInstallScript: true } } })
    )
    expect(await appPackages(dir)).toEqual({ modules: join(root, 'node_modules'), manifest: join(root, 'package.json') })
    expect(JSON.parse(readFileSync(join(root, '.powers.json'), 'utf8'))).toEqual({ scripts: ['better-sqlite3'] })
    expect(existsSync(join(root, '.scripts-ran'))).toBe(true)
  })
})

const registry = 'https://registry.npmjs.org/'
const entry = (name: string, resolved?: string, more: object = {}) => ({ version: '1.0.0', ...(resolved && { resolved }), ...more, _name: name })
function lock(...entries: ReturnType<typeof entry>[]) {
  const packages: Record<string, object> = { '': { name: 'renshi-app-packages' } }
  for (const { _name, ...rest } of entries) packages[_name] = rest
  return { name: 'renshi-app-packages', lockfileVersion: 3, packages }
}

describe('the resolved lock', () => {
  it('passes when every package is a tarball of a configured registry', () => {
    const corporate = 'https://npm.example.com/api/npm/main/'
    expect(
      lockProblem(
        lock(
          entry('node_modules/fuse.js', `${registry}fuse.js/-/fuse.js-7.0.0.tgz`),
          entry('node_modules/a/node_modules/@s/b', `${corporate}@s/b/-/b-1.0.0.tgz`),
          entry('node_modules/a/node_modules/c', undefined, { inBundle: true }),
          entry('node_modules/d')
        ),
        [corporate]
      )
    ).toBeUndefined()
  })

  it('refuses a package from git, another host, a file or a link, before anything is fetched', () => {
    const refused = (resolved: string) =>
      `fuse.js would come from ${resolved}, not from the npm registry: an app's packages come only from the registry.`
    for (const resolved of ['git+ssh://git@github.com/krisk/Fuse.git#93bad12', 'https://example.com/fuse.js-7.0.0.tgz', 'https://registry.npmjs.org.evil.com/x.tgz', 'file:../fuse'])
      expect(lockProblem(lock(entry('node_modules/fuse.js', resolved)), [registry]), resolved).toBe(refused(resolved))
    expect(lockProblem(lock(entry('node_modules/fuse.js', '../fuse', { link: true })), [registry])).toBe(refused('../fuse'))
    expect(lockProblem(lock(entry('../fuse', `${registry}x.tgz`)), [registry])).toMatch(/^\.\.\/fuse would come from/)
    expect(lockProblem(lock({ ...entry('node_modules/fuse.js'), version: 'github:krisk/Fuse' }), [registry])).toMatch(/^fuse.js would come from github:krisk\/Fuse/)
    expect(lockProblem({ lockfileVersion: 1, dependencies: {} }, [registry])).toMatch(/npm 7 or later/)
  })

  it('names the packages with install scripts by their folder', () => {
    expect(
      scriptedPackages(
        lock(
          entry('node_modules/plain', `${registry}x.tgz`),
          entry('node_modules/better-sqlite3', `${registry}x.tgz`, { hasInstallScript: true }),
          entry('node_modules/a/node_modules/@s/gyp', `${registry}x.tgz`, { hasInstallScript: true }),
          entry('node_modules/b/node_modules/better-sqlite3', `${registry}x.tgz`, { hasInstallScript: true })
        )
      )
    ).toEqual(['@s/gyp', 'better-sqlite3'])
  })
})

describe('links in the packages folder', () => {
  it('allows links inside it (npm’s .bin) and names one leading out, even a broken one', () => {
    const root = temp('renshi-links-')
    mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true })
    mkdirSync(join(root, 'node_modules', 'a'))
    writeFileSync(join(root, 'node_modules', 'a', 'cli.js'), '')
    symlinkSync('../a/cli.js', join(root, 'node_modules', '.bin', 'a'))
    expect(linkLeaving(root)).toBeUndefined()

    symlinkSync(tmpdir(), join(root, 'node_modules', 'a', 'out'))
    expect(linkLeaving(root)).toBe(join('node_modules', 'a', 'out'))
    rmSync(join(root, 'node_modules', 'a', 'out'))
    symlinkSync('../../../../nowhere', join(root, 'node_modules', 'a', 'broken'))
    expect(linkLeaving(root)).toBe(join('node_modules', 'a', 'broken'))
  })
})

/** A local npm registry serving the given packages (name → package.json fields and files), as npm's own would. */
async function localRegistry(packages: (port: number) => Record<string, { manifest: object; files?: Record<string, string> }>) {
  const work = temp('renshi-registry-')
  const tarballs = new Map<string, { file: string; integrity: string }>()
  const server: Server = createServer((req, res) => {
    const port = (server.address() as AddressInfo).port
    const path = decodeURIComponent(req.url ?? '')
    for (const [name, { file, integrity }] of tarballs) {
      const tarball = `http://127.0.0.1:${port}/${name}/-/${basename(file)}`
      if (path === `/${name}`) {
        const manifest = JSON.parse(readFileSync(join(work, name, 'package.json'), 'utf8'))
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': { ...manifest, dist: { tarball, integrity } } } }))
      }
      if (path === new URL(tarball).pathname) return res.end(readFileSync(file))
    }
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  for (const [name, { manifest, files = {} }] of Object.entries(packages(port))) {
    const dir = join(work, name)
    mkdirSync(dir)
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...manifest }))
    for (const [file, text] of Object.entries({ 'index.js': 'module.exports = 1\n', ...files })) writeFileSync(join(dir, file), text)
    const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work, dir], { encoding: 'utf8' }))
    const file = join(work, filename)
    tarballs.set(name, { file, integrity: `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}` })
  }
  return { server, port }
}

describe('installing with npm (a local registry)', () => {
  const saved = { ...process.env }
  let server: Server
  let port: number
  beforeAll(async () => {
    // npm reads its registry, cache and user config from the environment: keep the user's out of the test.
    const config = temp('renshi-npm-')
    writeFileSync(join(config, 'npmrc'), '')
    for (const key of Object.keys(process.env)) if (key.toLowerCase().startsWith('npm_config_')) delete process.env[key]
    Object.assign(process.env, { npm_config_cache: join(config, 'cache'), npm_config_userconfig: join(config, 'npmrc'), npm_config_update_notifier: 'false' })
    const postinstall = `node -e "require('fs').writeFileSync('ran', '')"`
    ;({ server, port } = await localRegistry((port) => ({
      marker: { manifest: { scripts: { postinstall } } },
      plain: { manifest: { dependencies: { marker: '^1.0.0' } } },
      // Its own dependency is a tarball on another host (localhost, not 127.0.0.1): only the lock shows it.
      sneaky: { manifest: { dependencies: { other: `http://localhost:${port}/marker/-/marker-1.0.0.tgz` } } }
    })))
    process.env.npm_config_registry = `http://127.0.0.1:${port}/`
  }, 60_000)
  afterAll(() => {
    server?.close()
    process.env = saved
  })

  it('installs a registry package without running its install script, and records it', async () => {
    const root = join(temp('renshi-packages-'), 'hash')
    await fetchPackages(root, { plain: '^1.0.0' })
    expect(existsSync(join(root, 'node_modules', 'plain', 'index.js'))).toBe(true)
    expect(existsSync(join(root, 'node_modules', 'marker', 'ran'))).toBe(false)
    expect(JSON.parse(readFileSync(join(root, '.powers.json'), 'utf8'))).toEqual({ scripts: ['marker'] })
    expect(existsSync(join(root, '.scripts-ran'))).toBe(false)

    await runPackageScripts(root)
    expect(existsSync(join(root, 'node_modules', 'marker', 'ran'))).toBe(true)
    expect(existsSync(join(root, '.scripts-ran'))).toBe(true)
  }, 60_000)

  it("installs an app's packages with no script run, until code the user trusts needs them (once, however many ask)", async () => {
    userData.dir = temp('renshi-userdata-')
    const dir = temp('renshi-app-')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', dependencies: { plain: '^1.0.0' } }))
    const { manifest } = (await appPackages(dir))!
    const root = join(manifest, '..')
    expect(existsSync(join(root, '.installed'))).toBe(true)
    expect(existsSync(join(root, 'node_modules', 'marker', 'ran'))).toBe(false)
    expect(scriptsToRun(root)).toEqual(['marker'])

    await Promise.all([runPackageScripts(root), runPackageScripts(root)])
    expect(existsSync(join(root, 'node_modules', 'marker', 'ran'))).toBe(true)
    expect(scriptsToRun(root)).toEqual([])
  }, 60_000)

  it('refuses a registry package whose own dependency comes from elsewhere, with nothing unpacked', async () => {
    const root = join(temp('renshi-packages-'), 'hash')
    await expect(fetchPackages(root, { sneaky: '^1.0.0' })).rejects.toThrow(
      `other would come from http://localhost:${port}/marker/-/marker-1.0.0.tgz, not from the npm registry: an app's packages come only from the registry.`
    )
    expect(existsSync(root)).toBe(false)
  }, 60_000)
})
