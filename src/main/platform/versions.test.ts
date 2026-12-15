import { describe, expect, it } from 'vitest'
import { inRange, olderThan, versionNumber } from './versions'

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

describe('inRange', () => {
  const range = '^24.22.3 || >=26.13.1'

  it('holds a version to each part of a Node.js range', () => {
    for (const v of ['v24.22.3', 'v24.23.0', 'v26.13.1', 'v26.14.0', 'v28.0.0']) expect(inRange(v, range), v).toBe(true)
    for (const v of ['v22.22.2', 'v24.22.2', 'v25.0.0', 'v25.99.0', 'v26.0.0', 'v26.13.0']) expect(inRange(v, range), v).toBe(false)
    expect(inRange('v25.0.0', '>=24.9.0')).toBe(true)
  })

  it('knows nothing without a version, or of a range written another way', () => {
    expect(inRange('', range)).toBeUndefined()
    expect(inRange('v24.22.3', '24.x || >=26')).toBeUndefined()
  })
})

describe('versionNumber', () => {
  it('reads the number of a --version line', () => {
    expect(versionNumber('2.1.311 (Claude Code)')).toBe('2.1.311')
    expect(versionNumber('codex-cli 0.175.0')).toBe('0.175.0')
    expect(versionNumber('dsh 0.3.0-rc.2')).toBe('0.3.0-rc.2')
    expect(versionNumber('not a version')).toBeUndefined()
  })
})
