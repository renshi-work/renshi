import { describe, expect, it } from 'vitest'
import { composerButtons } from './composer-buttons'

describe('composerButtons', () => {
  it('keeps Stop while the agent works, with Add to queue beside it once the box holds something', () => {
    expect(composerButtons({ running: true, hasContent: true, queuePaused: false })).toEqual({ stop: true, send: true, queue: true })
  })

  it('shows Stop alone while the agent works and the box is empty', () => {
    expect(composerButtons({ running: true, hasContent: false, queuePaused: false })).toEqual({ stop: true, send: false, queue: false })
  })

  it('shows Send alone while the agent is idle, draft or not', () => {
    expect(composerButtons({ running: false, hasContent: true, queuePaused: false })).toEqual({ stop: false, send: true, queue: false })
    expect(composerButtons({ running: false, hasContent: false, queuePaused: false })).toEqual({ stop: false, send: true, queue: false })
  })

  it('keeps Send, not Add to queue, while the queue is paused', () => {
    expect(composerButtons({ running: false, hasContent: true, queuePaused: true })).toEqual({ stop: false, send: true, queue: false })
    expect(composerButtons({ running: true, hasContent: true, queuePaused: true })).toEqual({ stop: true, send: true, queue: false })
  })
})
