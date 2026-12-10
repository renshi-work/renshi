import { describe, expect, it } from 'vitest'
import { briefedMessage } from './briefing'

const host = (briefing: string, changed: boolean) => {
  const h = { delivered: 0, briefing: () => briefing, briefingChanged: () => changed, briefingDelivered: () => void h.delivered++ }
  return h
}

describe('briefedMessage', () => {
  it('puts the briefing before the first request', () => {
    const h = host('You test the app.', false)
    expect(briefedMessage(h, 'Check the login', true)).toBe('You test the app.\n\n# Request\nCheck the login')
    expect(h.delivered).toBe(1)
    expect(briefedMessage(host('', false), 'Hi', true)).toBe('Hi')
  })

  it('sends a later message as it is, unless the briefing changed', () => {
    const same = host('B', false)
    expect(briefedMessage(same, 'Next', false)).toBe('Next')
    expect(same.delivered).toBe(0)
    const changed = host('New B', true)
    expect(briefedMessage(changed, 'Next', false)).toMatch(/^# Update from the app\n.*these win\.\n\nNew B\n\n# Request\nNext$/s)
    expect(changed.delivered).toBe(1)
  })

  it('says the old briefing no longer holds when nothing is left of it', () => {
    expect(briefedMessage(host('', true), 'Next', false)).toMatch(/disregard the ones it gave you earlier[\s\S]*# Request\nNext$/)
  })
})
