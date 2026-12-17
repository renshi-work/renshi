import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HOST_MODULES, SDK_VERSION } from '@renshi/app-sdk'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type * as Packages from './packages'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getAppPath: () => tmpdir(), isPackaged: false } }))
// A fixture's packages, as npm would have installed them (`packages.ts`), without npm.
const installed = vi.hoisted(() => new Map<string, string>())
vi.mock('./packages', async (actual) => {
  const real = await actual<typeof Packages>()
  return {
    ...real,
    appPackages: async (dir: string) => {
      const root = installed.get(dir)
      return root ? { modules: join(root, 'node_modules'), manifest: join(root, 'package.json') } : real.appPackages(dir)
    }
  }
})

const { buildApp, sdkMismatch } = await import('./compile')

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

/** An app's folder: a package.json with `renshi` (and `sdk` when given) and an app.tsx. */
function app(sdk?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'renshi-sdk-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', renshi: { name: 'Probe', ...(sdk && { sdk }) } }))
  writeFileSync(join(dir, 'app.tsx'), 'export default function Probe() { return null }\n')
  return dir
}

describe("an app's renshi.sdk", () => {
  it('runs an app made for SDK 1, or that names none', () => {
    expect(sdkMismatch()).toBeUndefined()
    expect(sdkMismatch('^1')).toBeUndefined()
    expect(sdkMismatch(`>=${SDK_VERSION}`)).toBeUndefined()
  })

  it('refuses one made for a newer, an older or an unreadable SDK in plain words', async () => {
    expect((await buildApp(app('^2'))).build.error).toBe(`This app needs a newer Renshi (SDK ^2); this Renshi has SDK ${SDK_VERSION}. Update Renshi to run it.`)
    expect(sdkMismatch('^0.4')).toMatch(/^This app was made for an older Renshi \(SDK \^0\.4\)/)
    expect(sdkMismatch('latest')).toMatch(/cannot read/)
  })
})

describe("an app's CSS", () => {
  it('keeps its classes when its source also holds text Tailwind cannot read', async () => {
    const dir = app()
    // A shell line in a string: `$((…))` is a candidate Tailwind's parser chokes on.
    writeFileSync(
      join(dir, 'app.tsx'),
      'const script = "echo $((1 + 2))"\nexport default function Probe() { return <pre className="grid-cols-[5rem_1fr]">{script}</pre> }\n'
    )
    const { build } = await buildApp(dir)
    expect(build.error).toBeUndefined()
    expect(build.css).toContain('grid-template-columns: 5rem 1fr')
  }, 60_000)
})

describe('the included apps', () => {
  it.each(['linear', 'jira', 'odoo', 'azure-devops', 'mail', 'testing'])('%s builds, its pages needing only the modules Renshi gives', async (name) => {
    const { build } = await buildApp(join(__dirname, '../../../../../resources/apps/vqa', name))
    expect(build.error).toBeUndefined()
    const required = new Set([...build.bundle!.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]))
    expect([...required].filter((id) => !(HOST_MODULES as readonly string[]).includes(id))).toEqual([])
    expect(required).toContain('@renshi/ui')
    // Their classes are built against Renshi's theme: a token class proves the theme's @theme rules were read.
    expect(build.css).toContain('.text-muted-foreground')
  }, 60_000)
})

describe('Testing', () => {
  it('runs in the files tier: Playwright and its programs are run by Renshi, never by the app', async () => {
    const { buildServer } = await import('./compile')
    const { appUses, serverTier } = await import('../server/powers')
    const server = await buildServer(join(__dirname, '../../../../../resources/apps/vqa/testing'))
    expect(serverTier(appUses(server!.code))).toBe('files')
  }, 60_000)
})

describe("Testing's skills", () => {
  it('read without a problem, each with the same practices.md beside it', async () => {
    const { readAppSkills } = await import('../skills')
    const { skills, problems } = readAppSkills(join(__dirname, '../../../../../resources/apps/vqa/testing'))
    expect(problems).toEqual([])
    expect(skills.map((s) => [s.name, Object.keys(s.files)])).toEqual([
      ['set-up', ['practices.md']],
      ['write-tests', ['practices.md']]
    ])
    expect(skills[0].files['practices.md']).toBe(skills[1].files['practices.md'])
  })
})

describe("SDK 1's old names", () => {
  it('builds an app importing @renshi/inbox and react-router-dom, and reading api', async () => {
    const dir = app()
    writeFileSync(
      join(dir, 'app.tsx'),
      "import { api, useProjects } from '@renshi/inbox'\nimport { Link } from 'react-router-dom'\n" +
        'export default function Probe() { const p = useProjects(); void api; return <Link to="/">{p.length}</Link> }\n'
    )
    const { build } = await buildApp(dir)
    expect(build.error).toBeUndefined()
    const required = new Set([...build.bundle!.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]))
    expect(required).toEqual(new Set(['@renshi/inbox', 'react-router-dom', 'react/jsx-runtime']))
    expect([...required].filter((id) => !(HOST_MODULES as readonly string[]).includes(id))).toEqual([])
  }, 60_000)
})

describe("an app's own files and its packages", () => {
  it('builds with its own JSON and a CSS file from its packages', async () => {
    const dir = app()
    const root = mkdtempSync(join(tmpdir(), 'renshi-sdk-packages-'))
    dirs.push(root)
    mkdirSync(join(root, 'node_modules', 'probe-styles'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'probe-styles', 'package.json'), JSON.stringify({ name: 'probe-styles', version: '1.0.0' }))
    writeFileSync(join(root, 'node_modules', 'probe-styles', 'styles.css'), '.probe-package-style { color: red }\n')
    installed.set(dir, root)
    writeFileSync(join(dir, 'data.json'), '{ "greeting": "own-data" }\n')
    writeFileSync(
      join(dir, 'app.tsx'),
      "import 'probe-styles/styles.css'\nimport data from './data.json'\nexport default function Probe() { return <p>{data.greeting}</p> }\n"
    )
    const { build } = await buildApp(dir)
    expect(build.error).toBeUndefined()
    expect(build.bundle).toContain('own-data')
    expect(build.css).toContain('.probe-package-style')
  }, 60_000)
})
