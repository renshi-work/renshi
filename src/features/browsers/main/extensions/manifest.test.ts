import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { BITWARDEN, LOOM, ONE_PASSWORD } from './known'
import { accessOf, factsOf, gapsOf, grantedOf, iconOf, newAccess, patternCovers, readManifest, refusalOf, type Manifest } from './manifest'

const FAKE_VAULT = resolve(__dirname, '../../../../../scripts/fixtures/browser-extensions/fakevault')
const dir = mkdtempSync(join(tmpdir(), 'renshi-manifest-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let n = 0
function folder(files: Record<string, string | Buffer>): string {
  const out = join(dir, `ext-${n++}`)
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(join(out, name, '..'), { recursive: true })
    writeFileSync(join(out, name), data)
  }
  return out
}

/** 1Password 8.12's manifest, as the store served it on 2026-12-18 (its permissions and sites, trimmed). */
const onePassword: Manifest = {
  manifest_version: 3,
  name: '__MSG_extName__',
  version: '8.12.50.20',
  default_locale: 'en',
  permissions: ['alarms', 'contextMenus', 'downloads', 'idle', 'management', 'nativeMessaging', 'notifications', 'privacy', 'scripting', 'storage', 'tabs', 'webNavigation', 'webRequest'],
  host_permissions: ['<all_urls>'],
  content_scripts: [{ matches: ['<all_urls>'] }, { matches: ['https://*.1password.com/*'] }],
  action: { default_title: '1Password', default_popup: 'popup/index.html' }
}

/** Loom 5.5's. */
const loom: Manifest = {
  manifest_version: 3,
  name: 'Loom – Screen Recorder & Screen Capture',
  version: '5.5.222',
  permissions: ['system.memory', 'activeTab', 'alarms', 'contextMenus', 'cookies', 'desktopCapture', 'scripting', 'offscreen', 'storage', 'tabCapture', 'webNavigation'],
  host_permissions: ['<all_urls>', '*://.loom.com/'],
  action: { default_popup: 'html/popup.html' }
}

describe('reading a manifest', () => {
  it('reads Fake Vault: its access, a popup, no gap', async () => {
    const manifest = await readManifest(FAKE_VAULT)
    const facts = await factsOf('fakevaultfakevaultfakevaultfakev', FAKE_VAULT, manifest)
    expect(facts).toMatchObject({ name: 'Fake Vault', version: '1.0.0', popup: true, support: 'full', gaps: [] })
    expect(facts.refused).toBeUndefined()
    expect(facts.granted).toEqual(['<all_urls>', 'scripting', 'storage', 'tabs', 'webRequest'])
    expect(accessOf(facts.granted, 'Work').map((a) => a.line)).toEqual(['Read and change your data on every site you open in Work'])
  })

  it('says what is wrong with a folder', async () => {
    await expect(readManifest(join(dir, 'nothing'), '~/code/harbour-ext')).rejects.toThrow(
      'No manifest.json in ~/code/harbour-ext. Pick the folder that holds it.'
    )
    await expect(readManifest(folder({ 'manifest.json': '{ nope' }), '~/x')).rejects.toThrow('not valid JSON')
    await expect(readManifest(folder({ 'manifest.json': '\uFEFF{"name":"BOM"}' }))).resolves.toMatchObject({ name: 'BOM' })
  })

  it('localizes __MSG_ names from the default locale, keys case-blind', async () => {
    const at = folder({ '_locales/en/messages.json': JSON.stringify({ extName: { message: '1Password – Password Manager' } }) })
    expect((await factsOf(ONE_PASSWORD, at, onePassword)).name).toBe('1Password – Password Manager')
    expect((await factsOf(ONE_PASSWORD, folder({}), onePassword)).name).toBe('__MSG_extName__')
  })

  it('picks the largest icon up to 128 px, and never a file outside the folder', async () => {
    const at = folder({ 'i16.png': 'a', 'i128.png': 'b', 'i256.png': 'c' })
    const icon = await iconOf({ icons: { 16: 'i16.png', 128: 'i128.png', 256: 'i256.png' } }, at)
    expect(icon).toBe(`data:image/png;base64,${Buffer.from('b').toString('base64')}`)
    expect(await iconOf({ action: { default_icon: 'i16.png' } }, at)).toContain('base64,YQ==')
    expect(await iconOf({ icons: { 128: '../../../../etc/hosts.png' } }, at)).toBeUndefined()
    expect(await iconOf({ icons: { 128: 'i16.exe' } }, at)).toBeUndefined()
  })

  it('refuses manifest version 2, and one that says no version', () => {
    expect(gapsOf('x', { manifest_version: 2, name: 'Old', version: '1' }).support).toBe('none')
    expect(gapsOf('x', { name: 'None', version: '1' }).support).toBe('none')
  })
})

describe('what it can do, in the user’s words', () => {
  it('says 1Password’s lines and its one known gap', async () => {
    const facts = await factsOf(ONE_PASSWORD, folder({}), onePassword)
    expect(accessOf(facts.granted, 'Work').map((a) => a.line)).toEqual([
      'Read and change your data on every site you open in Work',
      'Manage your downloads',
      'Manage your other extensions',
      'Talk to apps on this computer',
      'Show notifications',
      'Change your privacy settings'
    ])
    expect(facts.gaps).toEqual([expect.objectContaining({ what: 'Unlocking with the 1Password app or Touch ID.' })])
    expect(facts.support).toBe('partial')
    expect(facts.note).toBe('It can’t use the 1Password app here: sign in to your account in it.')
  })

  it('warns that most of Loom does not work', async () => {
    const facts = await factsOf(LOOM, folder({}), loom)
    expect(accessOf(facts.granted, 'Work').map((a) => a.line)).toEqual(['Read and change your data on every site you open in Work', 'Record your screen'])
    expect(facts.support).toBe('most-missing')
    expect(facts.gaps[0].works).toBe('Its settings and your library of recordings.')
    // An unknown recorder gets the same from the rules.
    expect(gapsOf('x'.repeat(32), loom)).toMatchObject({ support: 'most-missing', gaps: [{ what: 'Recording the screen, a tab or the camera.' }] })
  })

  it('reads the gaps from the permissions when it knows nothing else', () => {
    const { gaps, support } = gapsOf('y'.repeat(32), { manifest_version: 3, name: 'A', version: '1', permissions: ['nativeMessaging', 'bookmarks'], action: { default_popup: 'p.html' } })
    expect(gaps.map((g) => g.what)).toEqual(['Working with its app on this computer.', 'Your bookmarks.'])
    expect(support).toBe('partial')
    expect(gapsOf(BITWARDEN, { manifest_version: 3, name: 'B', version: '1', permissions: ['sidePanel'] }).gaps).toHaveLength(1)
    expect(gapsOf('z'.repeat(32), { manifest_version: 3, name: 'P', version: '1', permissions: ['sidePanel'] }).support).toBe('most-missing')
  })

  it('names a few sites, then counts the others', () => {
    const lines = (granted: string[]) => accessOf(granted, 'Work').map((a) => a.line)
    expect(lines(['https://github.com/*'])).toEqual(['Read and change your data on github.com'])
    expect(lines(['https://github.com/*', 'https://*.gitlab.com/*'])).toEqual(['Read and change your data on github.com and gitlab.com'])
    expect(lines(['https://github.com/*', 'https://a.com/*', 'https://b.com/*'])).toEqual(['Read and change your data on a.com and 2 other sites'])
    expect(lines(['clipboardRead', 'clipboardWrite', 'tabs'])).toEqual(['Read and change what you copy and paste', 'See the address of every page you open in Work'])
    expect(lines(['storage', 'file:///*'])).toEqual(['Read the files on this computer you open in Work'])
    expect(lines(['<all_urls>'])).toEqual(['Read and change your data on every site you open in Work'])
  })

  it('takes access from permissions, sites and content scripts, not optional ones', () => {
    expect(grantedOf({ permissions: ['storage'], host_permissions: ['https://a.com/*'], content_scripts: [{ matches: ['https://b.com/*'] }], optional_permissions: ['bookmarks'] })).toEqual([
      'https://a.com/*',
      'https://b.com/*',
      'storage'
    ])
  })

  it('finds what an update asks for that was not granted', () => {
    const asks = (before: string[], next: string[]) => newAccess(before, next, 'Work').map((a) => a.ask)
    expect(asks(['storage', '<all_urls>'], ['storage', '<all_urls>', 'alarms', 'https://x.com/*', 'tabs'])).toEqual([])
    expect(asks(['storage'], ['storage', 'bookmarks'])).toEqual(['reading and changing your bookmarks'])
    expect(asks(['https://*.github.com/*'], ['https://api.github.com/*', 'https://gitlab.com/*'])).toEqual(['reading and changing your data on gitlab.com'])
    expect(asks(['https://github.com/*'], ['<all_urls>'])).toEqual(['reading and changing your data on every site'])
    expect(asks(['clipboardWrite'], ['clipboardWrite', 'clipboardRead'])).toEqual(['reading and changing what you copy and paste'])
  })

  it('takes a site as granted only when a granted pattern matches all of it', () => {
    const asks = (before: string[], next: string[]) => newAccess(before, next, 'Work').map((a) => a.ask)
    // A host does not cover its subdomains, nor one scheme the other.
    expect(asks(['https://google.com/*'], ['*://*.google.com/*'])).toEqual(['reading and changing your data on google.com'])
    expect(asks(['https://a.com/*'], ['http://a.com/*'])).toEqual(['reading and changing your data on a.com'])
    expect(asks(['*://*.google.com/*'], ['https://mail.google.com/*', 'http://google.com/x'])).toEqual([])
    // Files on this computer are new access, but under <all_urls>.
    expect(asks(['https://*/*'], ['file:///*'])).toEqual(['reading the files on this computer you open'])
    expect(asks(['<all_urls>'], ['file:///home/*', '*://*/*'])).toEqual([])
    expect(asks(['https://*/*'], ['<all_urls>'])).toEqual(['reading and changing your data on every site'])
  })

  it('compares match patterns as Chrome reads them', () => {
    expect(patternCovers('*://*/*', 'https://x.com/a/*')).toBe(true)
    expect(patternCovers('*://*/*', 'ws://x.com/*')).toBe(false)
    expect(patternCovers('https://a.com/x/*', 'https://a.com/x/y/*')).toBe(true)
    expect(patternCovers('https://a.com/x/*', 'https://a.com/*')).toBe(false)
    expect(patternCovers('https://a.com/*', 'https://a.com:8080/*')).toBe(true)
    expect(patternCovers('https://a.com:8080/*', 'https://a.com/*')).toBe(false)
    expect(patternCovers('https://*.a.com/*', 'https://*.b.a.com/*')).toBe(true)
    expect(patternCovers('https://*.b.a.com/*', 'https://*.a.com/*')).toBe(false)
    expect(patternCovers('https://a.com/*', 'https://evila.com/*')).toBe(false)
    expect(patternCovers('https://*.a.com/*', 'https://evila.com/*')).toBe(false)
    // One Chrome refuses grants nothing: nothing to ask.
    expect(patternCovers('https://a.com/*', 'chrome://settings/*')).toBe(true)
  })

  it('refuses a version Chrome does not read', () => {
    const base = { manifest_version: 3, name: 'A' }
    expect(refusalOf({ ...base, version: '1.2.3.4' })).toBeUndefined()
    expect(refusalOf({ ...base, version: '1..2' })).toContain('not one Chrome reads')
    expect(refusalOf({ ...base, version: '..' })).toContain('not one Chrome reads')
    expect(refusalOf({ ...base, version: '1.2.3.4.5' })).toContain('not one Chrome reads')
  })

  it('gives an unpacked folder no known words, whatever id its key claims', async () => {
    const facts = await factsOf(ONE_PASSWORD, folder({}), onePassword, { unpacked: true })
    expect(facts.note).not.toContain('1Password app')
    expect(facts.gaps.map((g) => g.what)).toEqual(['Working with its app on this computer.', 'Managing your downloads.'])
    expect(facts.support).toBe('partial')
  })
})
