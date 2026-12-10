import { describe, expect, it, vi } from 'vitest'
import type { OpenInApp } from '../shared'
import { openInHandlers, type OpenInHandlersDeps } from './handlers'

const APPS: OpenInApp[] = [
  { id: 'finder', name: 'Finder', kind: 'files' },
  { id: 'zed', name: 'Zed', kind: 'editor' }
]

function handlersWith(preferred: string) {
  const deps: OpenInHandlersDeps = {
    apps: async () => APPS,
    open: vi.fn(async () => {}),
    cwd: (id) => {
      if (id !== 's1') throw new Error('That session no longer exists.')
      return '/work/s1'
    },
    preferred: () => preferred,
    remember: vi.fn()
  }
  return { handlers: openInHandlers(deps), deps }
}

describe('openIn handlers', () => {
  it('opens the session folder in the preferred app without remembering anything', async () => {
    const { handlers, deps } = handlersWith('nope')
    await handlers.open('s1')
    expect(deps.open).toHaveBeenCalledWith('/work/s1', 'zed')
    expect(deps.remember).not.toHaveBeenCalled()
  })

  it('remembers an app the user picked when it is a new one', async () => {
    const { handlers, deps } = handlersWith('zed')
    await handlers.open('s1', 'zed')
    expect(deps.remember).not.toHaveBeenCalled()
    await handlers.open('s1', 'finder')
    expect(deps.open).toHaveBeenLastCalledWith('/work/s1', 'finder')
    expect(deps.remember).toHaveBeenCalledWith('finder')
  })

  it('refuses a session that is not open', async () => {
    await expect(handlersWith('zed').handlers.open('gone')).rejects.toThrow('That session no longer exists.')
  })
})
