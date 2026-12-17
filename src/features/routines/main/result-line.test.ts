import { describe, expect, it } from 'vitest'
import { errorLine, resultLine, saysNothing } from './result-line'

describe('resultLine', () => {
  it.each([
    ['6 new tickets, none urgent\n\nMore below.', '6 new tickets, none urgent'],
    ['\n\n## Summary: **3** bugs\n- one', 'Summary: 3 bugs'],
    ['- [x] *Done* with `npm test`', 'Done with npm test'],
    ['> 1. See [the report](renshi://x) and ![shot](a.png)', 'See the report and shot'],
    ['---\n```\nsnake_case_name stays_', 'snake_case_name stays_'],
    ['~~Old~~ __new__ _thing_ <https://acme.dev>', 'Old new thing https://acme.dev'],
    ['**Nothing to report**: 1,204 tests passed', 'Nothing to report: 1,204 tests passed'],
    ['2 * 3 * 4 = 24', '2 * 3 * 4 = 24']
  ])('%j reads %j', (message, line) => expect(resultLine(message)).toBe(line))

  it('is none when nothing is said', () => {
    expect(resultLine(undefined)).toBeUndefined()
    expect(resultLine('\n---\n')).toBeUndefined()
  })

  it('cuts a long one at a word', () => {
    const line = resultLine('word '.repeat(60))!
    expect(line.length).toBeLessThanOrEqual(140)
    expect(line).toMatch(/ word…$/)
    expect(resultLine('x'.repeat(300))).toBe(`${'x'.repeat(139)}…`)
  })
})

it('an error is its first line', () => {
  expect(errorLine('\nusage limit reached\n  at x')).toBe('usage limit reached')
  expect(errorLine('')).toBe('It stopped without saying why.')
})

it('hears "Nothing to report" at the start only, in any case', () => {
  expect(saysNothing('NOTHING to report: all green')).toBe(true)
  expect(saysNothing('There is nothing to report')).toBe(false)
  expect(saysNothing(undefined)).toBe(false)
})
