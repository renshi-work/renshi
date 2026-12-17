import { describe, expect, it } from 'vitest'
import { changeParts } from './ask-change'

const MESSAGE = 'Summarize the Linear tickets created since your last run. Put the urgent ones first, then the ones that wait on us.'

describe('changeParts', () => {
  it('a short value is shown whole, before and after', () => {
    expect(changeParts('Weekdays at 09:00', 'Weekdays at 08:00')).toEqual([
      { kind: 'removed', text: 'Weekdays at 09:00' },
      { kind: 'added', text: 'Weekdays at 08:00' }
    ])
  })

  it('words added to a message stand out after the ones it keeps', () => {
    expect(changeParts(MESSAGE, `${MESSAGE} Skip the ones Anouar created.`)).toEqual([
      { kind: 'same', text: `${MESSAGE} ` },
      { kind: 'added', text: 'Skip the ones Anouar created.' }
    ])
  })

  it('a change in the middle, or words taken out', () => {
    expect(changeParts(MESSAGE, MESSAGE.replace('urgent', 'oldest'))).toEqual([
      { kind: 'same', text: 'Summarize the Linear tickets created since your last run. Put the ' },
      { kind: 'removed', text: 'urgent ' },
      { kind: 'added', text: 'oldest ' },
      { kind: 'same', text: 'ones first, then the ones that wait on us.' }
    ])
    expect(changeParts(MESSAGE, MESSAGE.split('. ')[0] + '.').map((p) => p.kind)).toEqual(['same', 'removed'])
  })

  it('another text altogether is shown whole', () => {
    const other = 'Run the whole test suite on rc. If a test fails, find the commit that broke it and say how to fix it.'
    expect(changeParts(MESSAGE, other).map((p) => p.text)).toEqual([MESSAGE, other])
  })
})
