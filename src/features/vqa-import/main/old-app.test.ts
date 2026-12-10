import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundleId, findOldApp, VQA_BUNDLE_ID } from './old-app'

const plist = (id: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n\t<key>CFBundleIdentifier</key>\n\t<string>${id}</string>\n</dict>\n</plist>\n`

/** These paths exist; each bundle's Info.plist names `ids[bundle]` (vQA's id by default). */
const files = (present: string[], listing: string[] = [], ids: Record<string, string> = {}) => ({
  exists: (p: string) => present.includes(p),
  list: () => listing,
  read: (p: string) => {
    const bundle = present.find((b) => p === join(b, 'Contents', 'Info.plist'))
    return bundle ? plist(ids[bundle] ?? VQA_BUNDLE_ID) : undefined
  }
})

const mac = { home: '/Users/me', exe: '/Applications/Renshi.app/Contents/MacOS/Renshi' }

describe('the old vQA app', () => {
  it('is found in /Applications, else in ~/Applications, on macOS', () => {
    expect(findOldApp('mac', mac, files(['/Applications/vQA.app']))).toEqual({ kind: 'bundle', path: '/Applications/vQA.app' })
    const own = join('/Users/me', 'Applications', 'vQA.app')
    expect(findOldApp('mac', mac, files([own]))).toEqual({ kind: 'bundle', path: own })
    expect(findOldApp('mac', mac, files([]))).toBeNull()
  })

  it("is only a bundle whose Info.plist names vQA's id, and never the running app's", () => {
    expect(findOldApp('mac', mac, files(['/Applications/vQA.app'], [], { '/Applications/vQA.app': 'com.example.other' }))).toBeNull()
    expect(findOldApp('mac', { ...mac, exe: '/Applications/vQA.app/Contents/MacOS/vQA' }, files(['/Applications/vQA.app']))).toBeNull()
    const unreadable = { ...files(['/Applications/vQA.app']), read: () => undefined }
    expect(findOldApp('mac', mac, unreadable)).toBeNull()
  })

  it('reads the bundle id of an XML Info.plist only', () => {
    expect(bundleId(plist('io.vikingqa.vqa'))).toBe('io.vikingqa.vqa')
    expect(bundleId('bplist00…')).toBeUndefined()
    expect(bundleId(undefined)).toBeUndefined()
  })

  it("is the per-user install's own uninstaller on Windows, and nothing without one", () => {
    const dir = join('C:/Users/me/AppData/Local', 'Programs', 'vQA')
    const places = { home: 'C:/Users/me', localAppData: 'C:/Users/me/AppData/Local', exe: 'C:/Users/me/AppData/Local/Programs/Renshi/Renshi.exe' }
    expect(findOldApp('windows', places, files([join(dir, 'vQA.exe')], ['vQA.exe', 'Uninstall vQA.exe']))).toEqual({
      kind: 'uninstaller',
      path: join(dir, 'Uninstall vQA.exe')
    })
    expect(findOldApp('windows', places, files([join(dir, 'vQA.exe')], ['vQA.exe', 'UNINSTALL VQA.EXE']))).toEqual({
      kind: 'uninstaller',
      path: join(dir, 'UNINSTALL VQA.EXE')
    })
    expect(findOldApp('windows', places, files([join(dir, 'vQA.exe')], ['vQA.exe', 'Uninstall Something.exe']))).toBeNull()
    expect(findOldApp('windows', places, files([join(dir, 'vQA.exe')], ['vQA.exe']))).toBeNull()
    expect(findOldApp('windows', places, files([]))).toBeNull()
  })

  it('is never the Windows install the running app is in', () => {
    const dir = join('C:/Users/me/AppData/Local', 'Programs', 'vQA')
    const places = { home: 'C:/Users/me', localAppData: 'C:/Users/me/AppData/Local', exe: join(dir.toUpperCase(), 'Renshi.exe') }
    expect(findOldApp('windows', places, files([join(dir, 'vQA.exe')], ['Uninstall vQA.exe']))).toBeNull()
  })

  it('is never looked for on Linux', () => {
    expect(findOldApp('linux', { home: '/home/me', exe: '/opt/Renshi/renshi' }, files(['/Applications/vQA.app']))).toBeNull()
  })
})
