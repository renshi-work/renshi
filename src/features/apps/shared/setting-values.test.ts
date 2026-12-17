import { describe, expect, it } from 'vitest'
import type { AppSettingDef, AppSource } from './apps'
import { choicesOf, settingProblem, settingsFor, settingValues, withSetting } from './setting-values'
import type { AppsSettingsPart } from './types'

const fields: AppSettingDef[] = [
  { id: 'config', label: 'Config', type: 'choice', choices: 'server', per: 'project' },
  { id: 'size', label: 'Size', type: 'choice', choices: [{ value: 's' }, { value: 'm' }] },
  { id: 'drafts', label: 'Drafts', type: 'switch' },
  { id: 'line', label: 'Line', type: 'text' }
]
const manifest = { name: 'Desk', fields }

describe('what an app reads of its settings', () => {
  it("its project's and the app's, nothing while unset, a switch off", () => {
    const values = { app: { size: 'm', line: 'Hi' }, projects: { '/a': { config: 'x.ts' } } }
    expect(settingsFor(fields, values, '/a')).toEqual({ config: 'x.ts', size: 'm', drafts: false, line: 'Hi' })
    expect(settingsFor(fields, values, '/b')).toEqual({ size: 'm', drafts: false, line: 'Hi' })
    expect(settingsFor(fields, undefined, undefined)).toEqual({ drafts: false })
  })

  it('not a choice its manifest no longer lists, nor a value of another type', () => {
    expect(settingsFor(fields, { app: { size: 'xl', line: true, drafts: 'yes' } }, undefined)).toEqual({ drafts: false })
  })

  it('never reads a project named as something every object has', () => {
    expect(settingsFor(fields, { projects: {} }, '__proto__')).toEqual({ drafts: false })
    expect(settingsFor(fields, { projects: {} }, 'constructor')).toEqual({ drafts: false })
  })
})

describe('a change', () => {
  it('is held to the field', () => {
    expect(settingProblem(manifest, 'config', '/a', 'x.ts')).toBeUndefined()
    expect(settingProblem(manifest, 'size', '/a', 'm')).toBe('"Size" is set for every project at once.')
    expect(settingProblem(manifest, 'drafts', undefined, 'true')).toBe('"Drafts" is on or off.')
    expect(settingProblem(manifest, 'line', undefined, 4)).toBe('"Line" takes a text.')
    expect(settingProblem(manifest, 'line', undefined, 'x'.repeat(2001))).toBe('"Line" is too long.')
    expect(settingProblem(manifest, 'line', undefined, null)).toBeUndefined()
  })

  it('takes out what is unset, and a project with nothing left', () => {
    const set = withSetting(undefined, 'config', '/a', ' x.ts ')
    expect(set).toEqual({ projects: { '/a': { config: 'x.ts' } } })
    expect(withSetting(set, 'config', '/a', null)).toEqual({ projects: {} })
    expect(withSetting({ app: { drafts: true, line: 'a' } }, 'drafts', undefined, false)).toEqual({ app: { line: 'a' } })
  })
})

it("starts a preview's values as the installation's it runs as, then its own", () => {
  const settings = {
    apps: [{ id: 'i1', app: 'you/desk', name: 'Desk', createdAt: 0, views: [], builtIn: { sessionId: 's', artifactId: 'a' }, settings: { app: { line: 'installed' } } }],
    appPreviews: {}
  } as unknown as AppsSettingsPart
  const preview: AppSource = { kind: 'artifact', sessionId: 's', artifactId: 'a' }
  expect(settingValues(settings, preview)).toEqual({ app: { line: 'installed' } })
  const own = { ...settings, appPreviews: { 'artifact:s:a': { sessionId: 's', artifactId: 'a', settings: { app: { line: 'mine' } } } } } as AppsSettingsPart
  expect(settingValues(own, preview)).toEqual({ app: { line: 'mine' } })
  expect(settingValues(own, { kind: 'installation', installationId: 'i1' })).toEqual({ app: { line: 'installed' } })
})

it('reads the choices a server.ts answers, whatever it answers', () => {
  expect(choicesOf(['a', ' a ', { value: 'b', label: 'B', hint: 3 }, null, 4, { label: 'none' }])).toEqual([{ value: 'a' }, { value: 'b', label: 'B' }])
  expect(() => choicesOf({ a: 1 })).toThrow('must return a list')
  expect(choicesOf(Array.from({ length: 300 }, (_, i) => `v${i}`))).toHaveLength(200)
})
