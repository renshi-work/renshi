import { describe, expect, it } from 'vitest'
import { olderThan } from './versions'

describe('olderThan', () => {
  it('compares releases and pre-releases as semver', () => {
    expect(olderThan('dsh 0.2.2-rc.1', '0.2.2-rc.5')).toBe(true)
    expect(olderThan('0.2.2-rc.5', '0.2.2-rc.5')).toBe(false)
    expect(olderThan('0.2.2-rc.10', '0.2.2-rc.5')).toBe(false)
    expect(olderThan('0.2.2', '0.2.2-rc.5')).toBe(false)
    expect(olderThan('0.2.2-rc.5', '0.2.2')).toBe(true)
    expect(olderThan('0.2.3-alpha.4', '0.2.2-rc.5')).toBe(false)
    expect(olderThan('0.2.1', '0.2.2-rc.5')).toBe(true)
    expect(olderThan('v24.8.0', '24.9')).toBe(true)
    expect(olderThan('v24.9.0', '24.9')).toBe(false)
  })

  it('knows nothing without a version', () => {
    expect(olderThan('', '0.2.2')).toBeUndefined()
  })
})
