import { describe, expect, it } from 'vitest'
import { composerButtons } from './composer-buttons'

describe('composerButtons', () => {
  it('keeps Stop while the agent works, with Add to queue beside it once the box holds something', () => {
    expect(composerButtons({ running: true, hasContent: true })).toEqual({ stop: true, send: true, queue: true })
  })

  it('shows Stop alone while the agent works and the box is empty', () => {
    expect(composerButtons({ running: true, hasContent: false })).toEqual({ stop: true, send: false, queue: false })
  })

  it('shows Send alone while the agent is idle, draft or not, the queue paused or not', () => {
    expect(composerButtons({ running: false, hasContent: true })).toEqual({ stop: false, send: true, queue: false })
    expect(composerButtons({ running: false, hasContent: false })).toEqual({ stop: false, send: true, queue: false })
  })
})
