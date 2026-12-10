import { describe, expect, it } from 'vitest'
import { hookPage, type HookablePage } from './page-hooks'

function fakePage() {
  const calls: string[] = []
  const page = {
    screenshot: async (options?: { path?: string }) => (calls.push(`shot ${options?.path ?? ''}`), Buffer.from('png')),
    bringToFront: async () => void calls.push('native front')
  }
  return { page: page as unknown as HookablePage, calls }
}

describe('hookPage', () => {
  it('wraps a page once however many agent connections adopt it, the latest hooks winning', async () => {
    const { page, calls } = fakePage()
    for (const name of ['first', 'second', 'third']) {
      hookPage(page, {
        activate: () => void calls.push(`activate ${name}`),
        screenshot: async (take) => {
          calls.push(`hide ${name}`)
          return take()
        }
      })
    }
    await page.screenshot({ path: 'a.png' })
    await page.bringToFront()
    expect(calls).toEqual(['hide third', 'shot a.png', 'activate third'])
  })
})
