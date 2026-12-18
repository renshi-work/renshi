import { describe, expect, it, vi } from 'vitest'
import { briefedMessage } from './briefing'

describe('briefedMessage', () => {
  it('puts the briefing before the first request, when there is one', () => {
    expect(briefedMessage({ briefing: () => 'You test the app.' }, 'Check the login', true)).toBe('You test the app.\n\n# Request\nCheck the login')
    expect(briefedMessage({ briefing: () => '' }, 'Hi', true)).toBe('Hi')
  })

  it('sends a later message as it is, without building the briefing', () => {
    const briefing = vi.fn(() => 'B')
    expect(briefedMessage({ briefing }, 'Next', false)).toBe('Next')
    expect(briefing).not.toHaveBeenCalled()
  })
})
