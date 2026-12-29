import { describe, expect, it } from 'vitest'
import { chromeUserAgent } from './user-agent'

const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.7559.60 Safari/537.36'

describe('chromeUserAgent', () => {
  it('drops the app and Electron tokens from the macOS, Windows and Linux defaults', () => {
    expect(chromeUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Renshi/0.9.0 Chrome/144.0.7559.60 Electron/40.1.0 Safari/537.36', 'Renshi')).toBe(CHROME_MAC)
    expect(chromeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Renshi/0.9.0 Chrome/144.0.7559.60 Electron/40.1.0 Safari/537.36', 'Renshi'))
      .toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.7559.60 Safari/537.36')
    expect(chromeUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Renshi/0.9.0 Chrome/144.0.7559.60 Electron/40.1.0 Safari/537.36', 'Renshi'))
      .toBe('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.7559.60 Safari/537.36')
  })

  it('leaves a Chrome user agent as it is', () => {
    expect(chromeUserAgent(CHROME_MAC, 'Renshi')).toBe(CHROME_MAC)
  })

  it('takes odd versions and app names', () => {
    expect(chromeUserAgent('Mozilla/5.0 (KHTML, like Gecko) renshi/1.0.0-beta.3+build.7 Chrome/144.0.0.0 Electron/41.0.0-alpha.2 Safari/537.36', 'renshi'))
      .toBe('Mozilla/5.0 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36')
    expect(chromeUserAgent('Mozilla/5.0 Re.nshi/1 Renshi/2 Chrome/144 Safari/537.36', 'Re.nshi')).toBe('Mozilla/5.0 Renshi/2 Chrome/144 Safari/537.36')
    expect(chromeUserAgent('Mozilla/5.0 Chrome/144 Electron/40 Safari/537.36', '')).toBe('Mozilla/5.0 Chrome/144 Safari/537.36')
  })

  it('keeps tokens that only start like the names', () => {
    const ua = 'Mozilla/5.0 Chrome/144 ElectronApp/2 RenshiHelper/3 Safari/537.36'
    expect(chromeUserAgent(ua, 'Renshi')).toBe(ua)
  })
})
