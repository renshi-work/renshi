import { describe, expect, it } from 'vitest'
import { rangeMajor, sdkRangeAccepts } from './range'

describe('sdkRangeAccepts', () => {
  const accepts = (range: string, version: string) => sdkRangeAccepts(range, version)

  it('reads caret ranges as npm does', () => {
    expect(accepts('^1', '1.0.0')).toBe(true)
    expect(accepts('^1', '1.9.3')).toBe(true)
    expect(accepts('^1', '2.0.0')).toBe(false)
    expect(accepts('^1.2', '1.1.9')).toBe(false)
    expect(accepts('^1.2.3', '1.2.3')).toBe(true)
    expect(accepts('^2', '1.0.0')).toBe(false)
    expect(accepts('^0.3', '0.3.9')).toBe(true)
    expect(accepts('^0.3', '0.4.0')).toBe(false)
  })

  it('reads tilde, exact, partial and comparator ranges', () => {
    expect(accepts('~1.2.0', '1.2.9')).toBe(true)
    expect(accepts('~1.2.0', '1.3.0')).toBe(false)
    expect(accepts('1.0.0', '1.0.0')).toBe(true)
    expect(accepts('1.0.0', '1.0.1')).toBe(false)
    expect(accepts('1', '1.4.0')).toBe(true)
    expect(accepts('1.x', '1.4.0')).toBe(true)
    expect(accepts('*', '7.0.0')).toBe(true)
    expect(accepts('>=1.1 <2', '1.5.0')).toBe(true)
    expect(accepts('>= 1.1 < 2', '2.0.0')).toBe(false)
    expect(accepts('>1', '1.9.9')).toBe(false)
    expect(accepts('<=1', '1.9.9')).toBe(true)
  })

  it('takes any alternative of ||', () => {
    expect(accepts('^2 || ^1', '1.0.0')).toBe(true)
    expect(accepts('^2 || ^3', '1.0.0')).toBe(false)
  })

  it('cannot read nonsense', () => {
    expect(accepts('latest', '1.0.0')).toBeUndefined()
    expect(accepts('', '1.0.0')).toBeUndefined()
    expect(accepts('^1 ||', '1.0.0')).toBeUndefined()
  })

  it('finds the lowest major a range names', () => {
    expect(rangeMajor('^2')).toBe(2)
    expect(rangeMajor('>=1.4 <3')).toBe(1)
    expect(rangeMajor('*')).toBeUndefined()
  })
})
