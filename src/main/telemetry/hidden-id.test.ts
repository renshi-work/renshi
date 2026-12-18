import { describe, expect, it } from 'vitest'
import { ANALYST_PROFILE_ID, QA_PROFILE_ID, STARTER_PROFILES, profileTelemetry } from '../../shared/profiles'
import { NO_PROFILE_ID } from '../../shared/core/no-profile'
import { hiddenId } from './hidden-id'

describe('a profile in usage events: which one is never said, only that it is the same one and who made it', () => {
  it('says whether Renshi or the user made it, and nothing for no profile', () => {
    const qa = STARTER_PROFILES.find((p) => p.id === QA_PROFILE_ID)!
    expect(profileTelemetry({ ...qa, instructions: 'Edited by the user' })).toEqual({ profile_id: QA_PROFILE_ID, profile_created_by: 'renshi' })
    expect(profileTelemetry({ id: 'f3a1…', name: 'Acme payments reviewer', instructions: 'Secret' })).toEqual({ profile_id: 'f3a1…', profile_created_by: 'user' })
    expect(profileTelemetry({ id: NO_PROFILE_ID, name: 'No profile', instructions: '' })).toEqual({ profile_id: 'none' })
  })

  it('sends a hash under the install\'s own key: the same on one install, another on the next, never the starter\'s id', () => {
    const one = hiddenId('key-one', ANALYST_PROFILE_ID)
    expect(one).toMatch(/^[0-9a-f]{16}$/)
    expect(one).not.toContain('analyst')
    expect(hiddenId('key-one', ANALYST_PROFILE_ID)).toBe(one)
    expect(hiddenId('key-one', QA_PROFILE_ID)).not.toBe(one)
    expect(hiddenId('key-two', ANALYST_PROFILE_ID)).not.toBe(one)
    expect(hiddenId('key-one', 'none')).toBe('none')
  })
})
