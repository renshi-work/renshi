import { describe, expect, it } from 'vitest'
import { composerButtons } from './composer-buttons'

describe('composerButtons', () => {
  it('keeps Stop while the agent works, with Send beside it once the box holds something', () => {
    expect(composerButtons({ running: true, hasContent: true })).toEqual({ stop: true, send: true })
  })

  it('shows Stop alone while the agent works and the box is empty', () => {
    expect(composerButtons({ running: true, hasContent: false })).toEqual({ stop: true, send: false })
  })

  it('shows Send alone while the agent is idle, draft or not', () => {
    expect(composerButtons({ running: false, hasContent: true })).toEqual({ stop: false, send: true })
    expect(composerButtons({ running: false, hasContent: false })).toEqual({ stop: false, send: true })
  })
})
