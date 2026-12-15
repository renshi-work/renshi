import '@/test-window-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppLinkTarget } from '@/lib/app-links'

const openExternal = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('@/lib/clients', async (original) => ({ ...(await original<object>()), systemClient: { openExternal } }))

const { openLink } = await import('./LinkCard')
const ISSUE = 'https://linear.app/acme/issue/ENG-12'
const open = vi.fn()
const app = (id: string): AppLinkTarget => ({ id, app: 'Linear', icon: null, open: (name) => open(id, name) })

describe('openLink (a plain click, in the chat, a document or the notes)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('opens the first installed app that knows the link, named after its words, and no browser', () => {
    openLink(ISSUE, 'Fix the login', [app('l1'), app('l2')])
    expect(open.mock.calls).toEqual([['l1', 'Fix the login']])
    expect(openExternal).not.toHaveBeenCalled()
  })

  it.each([ISSUE, 'linear.app/acme/issue/ENG-12/', '', undefined])('gives no name when the words are its address or none (%s)', (words) => {
    openLink(ISSUE, words, [app('l1')])
    expect(open.mock.calls).toEqual([['l1', undefined]])
  })

  it('opens the default browser for any other link', () => {
    openLink(ISSUE, 'Fix the login', [])
    expect(openExternal.mock.calls).toEqual([[ISSUE]])
    expect(open).not.toHaveBeenCalled()
  })
})
