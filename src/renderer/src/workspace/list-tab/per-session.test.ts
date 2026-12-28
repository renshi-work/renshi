import { describe, expect, it } from 'vitest'
import { perSession } from './per-session'

describe('what the panel keeps per session', () => {
  it('gives back what was kept for that session, and the initial value for another', () => {
    const kept = perSession(() => ({ openPaths: {} as Record<string, string> }))
    kept.set('s1', { openPaths: { a: 'notes/b.md' } })
    expect(kept.get('s1')).toEqual({ openPaths: { a: 'notes/b.md' } })
    expect(kept.get('s2')).toEqual({ openPaths: {} })
  })

  it('keeps a falsy value as it was', () => {
    const kept = perSession<string | null>(() => 'first')
    kept.set('s1', null)
    expect(kept.get('s1')).toBeNull()
  })
})
