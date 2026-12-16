import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { NO_PROFILE_ID } from '../../shared/profiles'
import type { AgentProfile } from '../../shared/core/profiles'
import { defaultProfilePatch, deleteProfile, saveProfile } from './profiles'

const settings = structuredClone(DEFAULT_SETTINGS)
const own: AgentProfile = { id: 'own-1', name: 'Reviewer', description: '', instructions: 'Review.' }

describe('profile rules', () => {
  it('deleting the default profile makes "No profile" the default', () => {
    expect(deleteProfile(settings, settings.defaultProfile)).toEqual({
      profiles: settings.profiles.filter((p) => p.id !== settings.defaultProfile),
      defaultProfile: NO_PROFILE_ID
    })
  })

  it('deleting another profile leaves the default', () => {
    expect(deleteProfile(settings, 'builtin:general')).not.toHaveProperty('defaultProfile')
  })

  it('refuses to delete a profile that no longer exists', () => {
    expect(() => deleteProfile(settings, 'gone')).toThrow('That profile no longer exists.')
  })

  it('adds a new profile after the others, and replaces one with the same id', () => {
    const added = saveProfile(settings, own).profiles!
    // Saved with the `tools` older versions read, all on.
    expect(added.at(-1)).toMatchObject({ id: 'own-1', name: 'Reviewer', tools: { browser: true, results: true, artifacts: true } })
    const renamed = saveProfile({ ...settings, profiles: added }, { ...own, name: 'Reviewer 2' }).profiles!
    expect(renamed).toHaveLength(added.length)
    expect(renamed.at(-1)!.name).toBe('Reviewer 2')
  })

  it('refuses a name another profile has, whatever its case', () => {
    expect(() => saveProfile(settings, { ...own, name: 'qa' })).toThrow('A profile named "qa" already exists.')
  })

  it('refuses to edit "No profile"', () => {
    expect(() => saveProfile(settings, { ...own, id: NO_PROFILE_ID })).toThrow('"No profile" cannot be edited.')
  })

  it('makes "No profile" or an existing profile the default, nothing else', () => {
    expect(defaultProfilePatch(settings, NO_PROFILE_ID)).toEqual({ defaultProfile: NO_PROFILE_ID })
    expect(defaultProfilePatch(settings, 'builtin:general')).toEqual({ defaultProfile: 'builtin:general' })
    expect(() => defaultProfilePatch(settings, 'gone')).toThrow('That profile no longer exists.')
  })
})
