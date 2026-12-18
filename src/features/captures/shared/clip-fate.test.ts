import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { clipBrowserFate } from './clip-fate'

const B1 = 'b1' as BrowserId
const C1 = 'c1' as ChatId
const C2 = 'c2' as ChatId
const clip = (identity?: string) => ({ browser: { id: B1, name: 'Wiki', ...(identity && { identity }) } })
const chat = { id: C1, hasBrowser: true, identities: ['work'] }

describe('clipBrowserFate', () => {
  it('gives a browser nobody drives', () => {
    expect(clipBrowserFate(clip('work'), [{ id: B1 }], chat)).toEqual({ fate: 'given', identityNotGiven: false })
    expect(clipBrowserFate(clip(), [{ id: B1 }], chat)).toEqual({ fate: 'given', identityNotGiven: false })
  })

  it('says when its identity is not given to the project (it is given all the same)', () => {
    expect(clipBrowserFate(clip('home'), [{ id: B1 }], chat)).toEqual({ fate: 'given', identityNotGiven: true })
    // Unknown identities: not said.
    expect(clipBrowserFate(clip('home'), [{ id: B1 }], { id: C1, hasBrowser: true })).toEqual({ fate: 'given', identityNotGiven: false })
  })

  it('leaves a closed browser, a chat without browser tools, and a driven browser', () => {
    expect(clipBrowserFate(clip(), [], chat).fate).toBe('closed')
    expect(clipBrowserFate(clip(), [{ id: B1 }], { ...chat, hasBrowser: false }).fate).toBe('no_tools')
    expect(clipBrowserFate(clip(), [{ id: B1, driver: C1 }], chat).fate).toBe('already')
    expect(clipBrowserFate(clip('home'), [{ id: B1, driver: C2 }], chat)).toEqual({ fate: 'other_chat', identityNotGiven: false })
  })
})
