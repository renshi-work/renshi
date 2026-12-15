import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { Settings, SettingsAction } from '../../shared/app-settings'
import { scopeVars } from '../../shared/variables'
import { NO_PROJECT } from '../../shared/core/no-project'

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0', isPackaged: false } }))
const { settingsPatch } = await import('./actions')

const P = '/work/acme'
const apply = (s: Settings, action: SettingsAction): Settings => ({ ...s, ...settingsPatch(s, action) })

function fixture(): Settings {
  const s = structuredClone(DEFAULT_SETTINGS)
  s.projects = {
    [P]: {
      environments: [
        { id: 'staging', name: 'Staging', url: 'https://staging.acme.test', env: [{ key: 'HTTP_PASSWORD', value: '', secret: true }] },
        { id: 'local', name: 'Local' }
      ],
      defaultEnvironment: 'staging'
    }
  }
  return s
}
const signIns = (s: Settings, env = 'staging') => s.projects[P].environments?.find((e) => e.id === env)?.httpSignIns ?? []

describe('project rules', () => {
  it('refuses project settings for No project, whatever the action', () => {
    expect(() => settingsPatch(fixture(), { type: 'environment.save', project: NO_PROJECT, environment: { id: 'x', name: 'Staging' } })).toThrow('No project')
    expect(() => settingsPatch(fixture(), { type: 'project.pin', project: NO_PROJECT, pinned: true })).toThrow('No project')
    expect(() => settingsPatch(fixture(), { type: 'variable.set', project: NO_PROJECT, scope: 'project', key: 'A', value: '1' })).toThrow('No project')
  })

  it('refuses a second environment of the same name, and removing the last one', () => {
    expect(() => settingsPatch(fixture(), { type: 'environment.save', project: P, environment: { id: 'x', name: 'staging' } })).toThrow('already an environment')
    const one = apply(fixture(), { type: 'environment.remove', project: P, id: 'local' })
    expect(() => settingsPatch(one, { type: 'environment.remove', project: P, id: 'staging' })).toThrow('at least one')
  })

  it('removing the default environment makes the first one left the default', () => {
    expect(apply(fixture(), { type: 'environment.remove', project: P, id: 'staging' }).projects[P].defaultEnvironment).toBe('local')
  })

  it('the default folder mode of new sessions', () => {
    expect(apply(fixture(), { type: 'project.worktrees', project: P, separateCopy: false }).projects[P].worktrees).toBe(false)
    expect(apply(fixture(), { type: 'project.worktrees', project: P, separateCopy: true }).projects[P].worktrees).toBe(true)
  })
})

describe('HTTP sign-in rows from the screen', () => {
  it('adds a draft row with empty fields, then fills its address (normalized)', () => {
    const draft = apply(fixture(), { type: 'sign-in.edit', project: P, environment: 'staging', id: 'r1' })
    expect(signIns(draft)).toEqual([{ id: 'r1', address: '', username: '', password: '' }])
    const filled = apply(draft, { type: 'sign-in.edit', project: P, environment: 'staging', id: 'r1', address: 'https://staging.acme.test/admin/' })
    expect(signIns(filled)[0].address).toBe('https://staging.acme.test/admin')
  })

  it('refuses an address that is not a site', () => {
    expect(() => settingsPatch(fixture(), { type: 'sign-in.edit', project: P, environment: 'staging', id: 'r1', address: 'not a site' })).toThrow()
  })

  it('declare picks a free name in the environment and uses it', () => {
    const s = apply(fixture(), { type: 'sign-in.edit', project: P, environment: 'staging', id: 'r1', address: 'https://staging.acme.test', declare: 'password' })
    expect(signIns(s)[0].password).toBe('HTTP_PASSWORD_2')
    expect(scopeVars(s, P, 'env:staging').find((v) => v.key === 'HTTP_PASSWORD_2')).toMatchObject({ value: '', secret: true })
    const user = apply(s, { type: 'sign-in.edit', project: P, environment: 'staging', id: 'r1', declare: 'username' })
    expect(signIns(user)[0].username).toBe('HTTP_USERNAME')
    expect(scopeVars(user, P, 'env:staging').find((v) => v.key === 'HTTP_USERNAME')).toMatchObject({ secret: false })
  })

  it('removes a row by id, a draft included', () => {
    const draft = apply(fixture(), { type: 'sign-in.edit', project: P, environment: 'staging', id: 'r1' })
    expect(signIns(apply(draft, { type: 'sign-in.remove', project: P, environment: 'staging', id: 'r1' }))).toEqual([])
    expect(() => settingsPatch(draft, { type: 'sign-in.remove', project: P, environment: 'staging', id: 'nope' })).toThrow('no such HTTP sign-in')
  })
})

describe('project avatar and pin', () => {
  it('sets, keeps and clears the avatar letters and colour', () => {
    const set = apply(fixture(), { type: 'project.avatar', project: P, letters: ' ws ', color: 3 })
    expect(set.projects[P].avatar).toEqual({ letters: 'ws', color: 3 })
    const lettersOnly = apply(set, { type: 'project.avatar', project: P, color: 0 })
    expect(lettersOnly.projects[P].avatar).toEqual({ letters: 'ws', color: undefined })
    const cleared = apply(lettersOnly, { type: 'project.avatar', project: P, letters: '' })
    expect(cleared.projects[P].avatar).toBeUndefined()
    expect(cleared.projects[P].environments).toHaveLength(2)
  })

  it('refuses letters that are not one or two letters or digits, and a colour out of range', () => {
    for (const letters of ['abc', 'a b', '🙂', '#']) expect(() => settingsPatch(fixture(), { type: 'project.avatar', project: P, letters })).toThrow('one or two')
    for (const color of [9, -1, 1.5]) expect(() => settingsPatch(fixture(), { type: 'project.avatar', project: P, color })).toThrow('1 to 8')
  })

  it('pins and unpins a project', () => {
    const pinned = apply(fixture(), { type: 'project.pin', project: P, pinned: true })
    expect(pinned.projects[P].pinned).toBe(true)
    expect(apply(pinned, { type: 'project.pin', project: P, pinned: false }).projects[P].pinned).toBeUndefined()
  })
})
