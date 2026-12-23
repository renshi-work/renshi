import { describe, expect, it, vi } from 'vitest'
import type { PreviewLook } from '../shared'
import type { AppsHost } from './host'

vi.mock('./electron', () => ({ userData: () => '/data', homeDir: () => '/home', appVersion: () => '0', includedAppsDir: () => '/apps' }))
const { withPreviewLook } = await import('./apps')
const { configureApps } = await import('./host')

const told: { key: string; look: PreviewLook | null }[] = []
configureApps({ previewLook: (event: { key: string; look: PreviewLook | null }) => told.push(event) } as unknown as AppsHost)

const source = { kind: 'artifact', sessionId: 's1', artifactId: 'a1' } as const

describe('check_app’s picture', () => {
  it('tells the window a plain look (no item highlight) for the picture, then gives the page back', async () => {
    told.length = 0
    let during: typeof told = []
    const value = await withPreviewLook(source, { plain: true }, async () => {
      during = [...told]
      return 'shot'
    })
    expect(value).toBe('shot')
    expect(during).toEqual([{ key: 'artifact:s1:a1', look: { plain: true } }])
    expect(told.at(-1)).toEqual({ key: during[0].key, look: null })
  })

  it('tells nothing for no look at all', async () => {
    told.length = 0
    await withPreviewLook(source, {}, async () => undefined)
    expect(told).toEqual([])
  })
})
