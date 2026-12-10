import { describe, expect, it } from 'vitest'
import { frameBuildId, frameBuildInfo } from './frame-builds'

describe('frameBuildId', () => {
  it('keeps the address of the same code, so a frame that loaded it ahead runs it as is', () => {
    expect(frameBuildId('installation:a', 3, 'code')).toBe('installation:a@3')
    expect(frameBuildId('installation:a', 3, 'code')).toBe('installation:a@3')
  })

  it('gives code changed under the same version a new address (a frame keeps the module it imported)', () => {
    const first = frameBuildId('installation:b', 1, 'one')
    const second = frameBuildId('installation:b', 1, 'two')
    expect(second).not.toBe(first)
    expect(frameBuildId('installation:b', 1, 'two')).toBe(second)
    expect(frameBuildId('installation:b', 2, 'two')).toBe('installation:b@2')
  })
})

describe('frameBuildInfo', () => {
  it('names the optional host modules the bundle requires', () => {
    expect(frameBuildInfo('installation:c', 0, { name: 'C', bundle: 'const d = require("date-fns")' }).uses).toEqual(['date-fns'])
  })

  it('says why a build without code does not run', () => {
    expect(frameBuildInfo('installation:c', 0, { name: 'C', error: 'app.tsx:1:1 nope' })).toMatchObject({ error: 'app.tsx:1:1 nope', uses: [] })
  })
})
