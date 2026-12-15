import { describe, expect, it } from 'vitest'
import { recordingFacts } from './lib'

const steps = (n: number) => Array.from({ length: n }, () => ({ at: 0, kind: 'click' as const, text: 'Click', url: '' }))
const issues = (n: number) => Array.from({ length: n }, () => ({ at: 0, kind: 'console' as const, text: 'boom', url: '' }))
const said = (r: Parameters<typeof recordingFacts>[0]) =>
  recordingFacts(r)
    .map((f) => (f.error ? `[${f.text}]` : f.text))
    .join(' · ')

describe('recordingFacts', () => {
  it('gives the length, the steps and the page errors, the errors marked', () => {
    expect(said({ video: 'v.mp4', durationMs: 42_000, steps: steps(6), issues: issues(1) })).toBe('0:42 · 6 steps · [1 error]')
    expect(said({ video: 'v.mp4', durationMs: 42_000, steps: steps(6), issues: issues(3) })).toBe('0:42 · 6 steps · [3 errors]')
  })

  it('leaves the errors out when the page had none', () => {
    expect(said({ video: 'v.mp4', durationMs: 5_000, steps: steps(2), issues: [] })).toBe('0:05 · 2 steps')
  })

  it('says one step', () => {
    expect(said({ video: 'v.mp4', durationMs: 1_000, steps: steps(1), issues: [] })).toBe('0:01 · 1 step')
  })

  it('says there is no video in place of the length', () => {
    expect(said({ video: undefined, durationMs: 9_000, steps: steps(6), issues: issues(1) })).toBe('6 steps · no video · [1 error]')
  })

  it('handles a long recording', () => {
    expect(said({ video: 'v.mp4', durationMs: 727_000, steps: steps(148), issues: issues(23) })).toBe('12:07 · 148 steps · [23 errors]')
  })
})
