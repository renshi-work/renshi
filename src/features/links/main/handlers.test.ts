import { describe, expect, it, vi } from 'vitest'
import { linksHandlers } from './handlers'

describe('links handlers', () => {
  it("answers with open-in's browser catalog and the favicon finder", async () => {
    const deps = {
      browsers: async () => [{ id: 'chrome', name: 'Chrome', kind: 'browser' as const }],
      defaultBrowser: async () => 'Chrome',
      openUrlIn: vi.fn(async () => {}),
      favicon: vi.fn(async () => null)
    }
    const handlers = linksHandlers(deps)
    expect(await handlers.browsers()).toEqual([{ id: 'chrome', name: 'Chrome', kind: 'browser' }])
    expect(await handlers.defaultBrowser()).toBe('Chrome')
    await handlers.openIn('https://x.io', 'chrome')
    expect(deps.openUrlIn).toHaveBeenCalledWith('https://x.io', 'chrome')
    expect(await handlers.favicon('https://x.io')).toBeNull()
  })
})
