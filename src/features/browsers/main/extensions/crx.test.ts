import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CrxError, download, DownloadError, extensionIdOfPath, readCrx3, storeCrxUrl, unzipInto } from './crx'
import { testCrx, testKey, testZip } from './test-crx'

const dir = mkdtempSync(join(tmpdir(), 'renshi-crx-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let n = 0
const fresh = () => join(dir, `out-${n++}`)

const key = testKey()
const other = testKey()
const zip = testZip({ 'manifest.json': '{"manifest_version":3,"name":"X","version":"1"}', 'js/a.js': 'console.log(1)' })

describe('readCrx3', () => {
  it('reads a CRX3 signed by the key its id comes from', () => {
    const crx = readCrx3(testCrx(zip, key), key.id)
    expect(crx.id).toBe(key.id)
    expect(crx.publicKey.equals(key.publicKey)).toBe(true)
    expect(crx.zip.equals(zip)).toBe(true)
  })

  it('refuses another extension than the one asked for', () => {
    expect(() => readCrx3(testCrx(zip, key), other.id)).toThrow('another extension')
  })

  it('refuses a header that claims an id its key does not give', () => {
    expect(() => readCrx3(testCrx(zip, key, { claimedId: other.id }), other.id)).toThrow('not signed by the extension')
  })

  it('refuses a bad signature, and a zip changed on the way', () => {
    expect(() => readCrx3(testCrx(zip, key, { signWith: other }), key.id)).toThrow('signature does not check')
    const changed = testCrx(zip, key)
    changed[changed.length - 30] ^= 0xff
    expect(() => readCrx3(changed, key.id)).toThrow('signature does not check')
  })

  it('refuses what is no CRX3', () => {
    expect(() => readCrx3(Buffer.from('PK\x03\x04 not a crx'), key.id)).toThrow(CrxError)
    const v2 = testCrx(zip, key)
    v2.writeUInt32LE(2, 4)
    expect(() => readCrx3(v2, key.id)).toThrow('old kind')
  })
})

describe('unzipInto', () => {
  it('unpacks into a fresh folder, plain files', async () => {
    const out = fresh()
    await unzipInto(zip, out)
    expect(readFileSync(join(out, 'js/a.js'), 'utf8')).toBe('console.log(1)')
    expect(statSync(join(out, 'js/a.js')).mode & 0o111).toBe(0)
    await expect(unzipInto(zip, out)).rejects.toThrow()
  })

  it('refuses an entry outside the folder', async () => {
    // adm-zip cleans names it writes: the name is changed in the zip's bytes (both headers), its CRC unchanged.
    const evil = testZip({ 'manifest.json': '{}', 'xx/evil.txt': 'boo' })
    const bytes = Buffer.from(evil.toString('latin1').replaceAll('xx/evil.txt', '../evil.txt'), 'latin1')
    const out = fresh()
    await expect(unzipInto(bytes, out)).rejects.toThrow('outside its folder')
    expect(() => statSync(join(out, '..', 'evil.txt'))).toThrow()
  })

  it('refuses more than the limits allow, whatever the zip says', async () => {
    const big = testZip({ 'a.txt': 'a'.repeat(5000) })
    await expect(unzipInto(big, fresh(), { bytes: 1000, files: 10 })).rejects.toThrow('larger than')
    // The entry claims to be small: inflating stops at the limit all the same.
    const lying = Buffer.from(big)
    const central = lying.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
    lying.writeUInt32LE(10, central + 24)
    await expect(unzipInto(lying, fresh(), { bytes: 1000, files: 10 })).rejects.toThrow(CrxError)
    await expect(unzipInto(testZip({ a: '1', b: '2', c: '3' }), fresh(), { bytes: 1000, files: 2 })).rejects.toThrow('more than 2 files')
  })
})

describe('ids and the store', () => {
  it('gives an unpacked folder Chrome’s id of its path', () => {
    expect(extensionIdOfPath('/Users/sam/code/ext', false)).toMatch(/^[a-p]{32}$/)
    expect(extensionIdOfPath('/Users/sam/code/ext', false)).not.toBe(extensionIdOfPath('/Users/sam/code/ext2', false))
    expect(extensionIdOfPath('c:\\code\\ext', true)).toBe(extensionIdOfPath('C:\\code\\ext', true))
  })

  it('asks the update service for the CRX3 of an id', () => {
    const url = new URL(storeCrxUrl(key.id, '156.0.8078.100'))
    expect(url.origin + url.pathname).toBe('https://clients2.google.com/service/update2/crx')
    expect(url.searchParams.get('acceptformat')).toBe('crx3')
    expect(url.searchParams.get('prodversion')).toBe('156.0.8078.100')
    expect(url.searchParams.get('x')).toBe(`id=${key.id}&uc=`)
  })
})

describe('download', () => {
  const served = (body: Buffer, status = 200) => (async () =>
    new Response(new Uint8Array(body), { status, headers: { 'content-length': String(body.length) } })) as unknown as typeof fetch

  it('streams the bytes, telling how far it is', async () => {
    const seen: [number, number | undefined][] = []
    const data = await download(served(Buffer.alloc(3000, 1)), 'https://x', { progress: (r, t) => seen.push([r, t]), every: 0 })
    expect(data.length).toBe(3000)
    expect(seen.at(-1)).toEqual([3000, 3000])
  })

  it('says what failed: the network, no such extension, too large, stopped', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await expect(download(failing, 'https://x')).rejects.toThrow(DownloadError)
    await expect(download(served(Buffer.from('Not found'), 404), 'https://x')).rejects.toThrow('no extension with that id')
    await expect(download(served(Buffer.alloc(3000)), 'https://x', { limit: 100 })).rejects.toThrow('larger than')
    const abort = new AbortController()
    abort.abort(new Error('stop'))
    const hangs = ((_url: string, init: RequestInit) => Promise.reject(init.signal?.reason)) as unknown as typeof fetch
    await expect(download(hangs, 'https://x', { signal: abort.signal })).rejects.toThrow('stop')
  })
})
