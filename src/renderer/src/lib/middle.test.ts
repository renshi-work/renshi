import { describe, expect, it } from 'vitest'
import { middleSplit } from './middle'

describe('a name shortened in its middle', () => {
  it('keeps its extensions and a little before them', () => {
    expect(middleSplit('an-extremely-long-component-name.integration.test.tsx')).toEqual(['an-extremely-long-component-name.integ', 'ration.test.tsx'])
  })

  it('keeps the end asked for, at most half of it', () => {
    expect(middleSplit('/private/var/folders/elsewhere/real.json', 10)).toEqual(['/private/var/folders/elsewhere', '/real.json'])
    expect(middleSplit('abcdefghijklmnopqrst', 15)).toEqual(['abcdefghij', 'klmnopqrst'])
  })

  it('leaves a short name whole, and a folder\'s', () => {
    expect(middleSplit('a-very-long-folder-name-for-checkout')).toEqual(['a-very-long-folder-name-for-checkout', ''])
    expect(middleSplit('apply-promo.ts')).toEqual(['apply-promo.ts', ''])
  })
})
