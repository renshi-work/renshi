import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { majorOf, surfaceProblems, type ApiFile } from './surface'
import { SDK_VERSION } from './version'

const ROOT = join(__dirname, '..')
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
const api = (major: number) => JSON.parse(read(`api/v${major}.json`)) as ApiFile
const current = api(majorOf(SDK_VERSION))

/**
 * The values each `declare module '…'` block of host-modules.d.ts exports (`export const NAME`, and the names of an
 * `export { … } from '@renshi/design/…'`, types left out); an alias block's `export * from`.
 */
function declared(): Map<string, string[] | string> {
  const out = new Map<string, string[] | string>()
  for (const [, id, body] of read('host-modules.d.ts').matchAll(/declare module '([^']+)' \{\n([\s\S]*?)\n\}/g)) {
    const alias = /export \* from '([^']+)'/.exec(body)
    const reexported = [...body.matchAll(/^ {2}export \{([^}]*)\} from /gm)].flatMap((m) => m[1].split(',').map((n) => n.trim()))
    const values = [...body.matchAll(/^ {2}export const (\w+)/gm)].map((m) => m[1]).concat(reexported.filter((n) => n && !n.startsWith('type ')))
    out.set(id, alias ? alias[1] : values)
  }
  return out
}

describe('@renshi/app-sdk', () => {
  it('has one version: SDK_VERSION, its package.json and the list of its major', () => {
    expect(JSON.parse(read('package.json')).version).toBe(SDK_VERSION)
    expect(current.sdk).toBe(SDK_VERSION)
    const majors = readdirSync(join(ROOT, 'api')).map((f) => Number(/^v(\d+)\.json$/.exec(f)?.[1]))
    expect(majors).toContain(majorOf(SDK_VERSION))
    expect(Math.max(...majors)).toBe(majorOf(SDK_VERSION))
  })

  it('declares for apps exactly the names it lists', () => {
    const modules = declared()
    expect([...modules.keys()].sort()).toEqual([...Object.keys(current.modules), ...Object.keys(current.aliases ?? {})].sort())
    for (const id of Object.keys(current.modules)) expect(surfaceProblems(id, modules.get(id) as string[], current)).toEqual([])
    for (const [alias, of] of Object.entries(current.aliases ?? {})) expect(modules.get(alias)).toBe(of)
  })

  it('refuses a released name that disappears, and a name it does not list', () => {
    const released: ApiFile = { sdk: '1.2.0', modules: { '@renshi/app': ['fetch', 'db'] } }
    expect(surfaceProblems('@renshi/app', ['fetch', 'db'], released, '1.2.0')).toEqual([])
    expect(surfaceProblems('@renshi/app', ['fetch'], released, '1.2.0')[0]).toMatch(/lost "db", released in SDK 1: removing it needs SDK 2\.0\.0/)
    expect(surfaceProblems('@renshi/app', ['fetch', 'db', 'more'], released, '1.2.0')[0]).toMatch(/has "more", not in api\/v1\.json/)
    // Once the major went up, the old list no longer binds: the new major's list does.
    expect(surfaceProblems('@renshi/app', ['fetch'], released, '2.0.0')[0]).toMatch(/read api\/v2\.json/)
  })
})
