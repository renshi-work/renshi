import { describe, expect, it } from 'vitest'
import type { BrowserId } from '../../../../shared/core/ids'
import type { PreparedExtension } from '../../shared'
import { consentAnswered, consentsIn, queueConsent, type HeldConsent } from './consent-queue'

const held = (token: string, browser = 'b1'): HeldConsent => ({ browserId: browser as BrowserId, prepared: { token } as PreparedExtension })

describe('the workspace’s consent queue', () => {
  it('keeps the one shown and puts a second behind it, never replacing it; the same question once', () => {
    let queue = queueConsent([], held('a'))
    queue = queueConsent(queue, held('b'))
    queue = queueConsent(queue, held('a'))
    expect(queue.map((c) => c.prepared.token)).toEqual(['a', 'b'])
    expect(consentAnswered(queue, 'a').map((c) => c.prepared.token)).toEqual(['b'])
  })

  it('a newer store page question in the same browser takes the place of the one main refused for it', () => {
    const store = (token: string, browser = 'b1'): HeldConsent => ({ ...held(token, browser), storePage: true })
    let queue = queueConsent([], store('a'))
    queue = queueConsent(queue, held('t'))
    queue = queueConsent(queue, store('c', 'b2'))
    queue = queueConsent(queue, store('b'))
    expect(queue.map((c) => c.prepared.token)).toEqual(['b', 't', 'c'])
    expect(queueConsent(queue, store('b')).map((c) => c.prepared.token)).toEqual(['b', 't', 'c'])
  })

  it('drops the questions of browsers gone from the workspace, and keeps the same queue when none went', () => {
    const queue = [held('a', 'b1'), held('b', 'b2')]
    expect(consentsIn(queue, new Set(['b1', 'b2'] as BrowserId[]))).toBe(queue)
    expect(consentsIn(queue, new Set(['b2'] as BrowserId[])).map((c) => c.prepared.token)).toEqual(['b'])
  })
})
