import { createHash, createPublicKey, createVerify, constants } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, posix, relative } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import AdmZip from 'adm-zip'

/**
 * A Chrome Web Store download (CRX3), checked before anything of it is written: its header names the extension it is
 * (`signed_header_data.crx_id`), one of its RSA keys hashes to that id and signs the header and the zip. Then the zip
 * is unpacked into a folder of its own, entry by entry, within limits. Nothing of it is ever run here: it is data until
 * Electron loads it as an extension.
 */

/** What one extension may unpack to: past this, a download is refused (a zip bomb, or not an extension). */
export const UNPACK_LIMITS = { bytes: 300 * 1024 * 1024, files: 20_000 }

/** Chrome's id from a hash: its first 16 bytes in hex, each digit 0–f written a–p. */
export function idFromHash(hash: Buffer): string {
  return [...hash.subarray(0, 16).toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')
}

/** The id of the extension whose public key (DER, SubjectPublicKeyInfo) this is: the store's, or a manifest `key`'s. */
export const extensionIdOfKey = (der: Buffer): string => idFromHash(createHash('sha256').update(der).digest())

/**
 * The id Chrome (and Electron's `loadExtension`) gives an unpacked folder without a `key`: the hash of its absolute
 * path's bytes (UTF-16 on Windows, with the drive letter in capitals).
 */
export function extensionIdOfPath(path: string, windows: boolean): string {
  const bytes = windows ? Buffer.from(path.replace(/^[a-z]:/, (d) => d.toUpperCase()), 'utf16le') : Buffer.from(path, 'utf8')
  return idFromHash(createHash('sha256').update(bytes).digest())
}

/** A download that is not what was asked for, in words for the person adding it. */
export class CrxError extends Error {}

export interface Crx {
  id: string
  /** The extension's own public key (DER): written as the manifest's `key`, so Electron gives it its store id. */
  publicKey: Buffer
  zip: Buffer
}

const MAGIC = 'Cr24'
const SIGNED_DATA_PREFIX = Buffer.from('CRX3 SignedData\x00', 'latin1')

/** A protobuf message's fields: [number, value] (length-delimited values as bytes, others skipped). */
function fields(buf: Buffer): [number, Buffer][] {
  const out: [number, Buffer][] = []
  let at = 0
  const varint = () => {
    let value = 0
    let shift = 0
    for (;;) {
      if (at >= buf.length || shift > 49) throw new CrxError('The download is not a Chrome extension.')
      const byte = buf[at++]
      value += (byte & 0x7f) * 2 ** shift
      shift += 7
      if (!(byte & 0x80)) return value
    }
  }
  while (at < buf.length) {
    const tag = varint()
    const wire = tag % 8
    const field = Math.floor(tag / 8)
    if (wire === 0) varint()
    else if (wire === 1) at += 8
    else if (wire === 5) at += 4
    else if (wire === 2) {
      const length = varint()
      if (at + length > buf.length) throw new CrxError('The download is not a Chrome extension.')
      out.push([field, buf.subarray(at, at + length)])
      at += length
    } else throw new CrxError('The download is not a Chrome extension.')
  }
  return out
}

/**
 * Reads and checks a CRX3: it must be the extension `expectedId`, signed by the key that id comes from. Throws a
 * `CrxError` saying what is wrong.
 */
export function readCrx3(data: Buffer, expectedId: string): Crx {
  if (data.length < 12 || data.toString('latin1', 0, 4) !== MAGIC) throw new CrxError('The download is not a Chrome extension.')
  if (data.readUInt32LE(4) !== 3) throw new CrxError('The download is an old kind of Chrome extension Renshi can’t check.')
  const headerSize = data.readUInt32LE(8)
  if (12 + headerSize > data.length) throw new CrxError('The download is not a Chrome extension.')
  const header = fields(data.subarray(12, 12 + headerSize))
  const zip = data.subarray(12 + headerSize)
  const signedHeaderData = header.find(([n]) => n === 10000)?.[1]
  const crxId = signedHeaderData && fields(signedHeaderData).find(([n]) => n === 1)?.[1]
  if (!signedHeaderData || !crxId || crxId.length !== 16) throw new CrxError('The download does not say which extension it is.')
  const id = idFromHash(crxId)
  if (id !== expectedId) throw new CrxError('The download is another extension than the one asked for.')
  // sha256_with_rsa (2) proofs: { public_key = 1, signature = 2 }. The extension's own is the one whose key hashes to its id.
  const proof = header
    .filter(([n]) => n === 2)
    .map(([, value]) => fields(value))
    .map((f) => ({ key: f.find(([n]) => n === 1)?.[1], signature: f.find(([n]) => n === 2)?.[1] }))
    .find((p) => p.key && extensionIdOfKey(p.key) === id)
  if (!proof?.key || !proof.signature) throw new CrxError('The download is not signed by the extension it says it is.')
  const length = Buffer.alloc(4)
  length.writeUInt32LE(signedHeaderData.length)
  let good: boolean
  try {
    const verifier = createVerify('sha256')
    verifier.update(SIGNED_DATA_PREFIX)
    verifier.update(length)
    verifier.update(signedHeaderData)
    verifier.update(zip)
    const key = createPublicKey({ key: proof.key, format: 'der', type: 'spki' })
    good = verifier.verify({ key, padding: constants.RSA_PKCS1_PADDING }, proof.signature)
  } catch {
    good = false
  }
  if (!good) throw new CrxError('The download’s signature does not check: it may have been changed on the way.')
  return { id, publicKey: Buffer.from(proof.key), zip: Buffer.from(zip) }
}

/** An entry's place inside the folder, or null when it would land outside it (or is no plain name). */
function entryPath(folder: string, name: string): string | null {
  if (!name || name.includes('\0') || name.includes('\\') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return null
  const normal = posix.normalize(name)
  if (normal === '..' || normal.startsWith('../') || posix.isAbsolute(normal)) return null
  const target = join(folder, normal)
  const inside = relative(folder, target)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) return normal === './' || normal === '.' ? folder : null
  return target
}

/**
 * Unpacks a zip into `folder`, which must not exist yet (made here: a fresh folder for each download). Refuses an entry
 * outside the folder, an encrypted one, one that does not check (size, CRC), and more than `limits` (bytes inflated as
 * they come, whatever the zip claims). Files are written plain (no link, no mode of the zip's).
 */
export async function unzipInto(zip: Buffer, folder: string, limits = UNPACK_LIMITS): Promise<void> {
  let archive: AdmZip
  let entries: AdmZip.IZipEntry[]
  try {
    archive = new AdmZip(zip)
    entries = archive.getEntries()
  } catch {
    throw new CrxError('The extension’s files could not be read.')
  }
  if (entries.length > limits.files) throw new CrxError(`The extension has more than ${limits.files.toLocaleString('en')} files.`)
  const tooLarge = new CrxError(`The extension is larger than ${Math.round(limits.bytes / 1024 / 1024)} MB unpacked.`)
  if (entries.reduce((sum, e) => sum + e.header.size, 0) > limits.bytes) throw tooLarge
  await mkdir(dirname(folder), { recursive: true })
  await mkdir(folder)
  let written = 0
  for (const entry of entries) {
    const target = entryPath(folder, entry.entryName)
    if (!target) throw new CrxError(`The extension has a file outside its folder: ${entry.entryName.slice(0, 80)}`)
    if (entry.isDirectory) {
      await mkdir(target, { recursive: true })
      continue
    }
    if (entry.header.flags & 1) throw new CrxError('The extension’s files are encrypted.')
    const left = limits.bytes - written
    const raw = entry.getCompressedData()
    let data: Buffer
    try {
      if (entry.header.method === 0) data = raw
      else if (entry.header.method === 8) data = inflateRawSync(raw, { maxOutputLength: Math.max(1, left) })
      else throw new CrxError('The extension’s files are packed in a way Renshi can’t read.')
    } catch (err) {
      if (err instanceof CrxError) throw err
      if (err instanceof RangeError) throw tooLarge
      throw new CrxError('The extension’s files could not be read.')
    }
    if (data.length > left) throw tooLarge
    if (data.length !== entry.header.size || crc32(data) !== entry.header.crc >>> 0) throw new CrxError('The extension’s files are damaged.')
    written += data.length
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data, { flag: 'wx', mode: 0o644 })
  }
}

/** Google's update service, where store extensions are downloaded and their updates found. */
export const STORE_ORIGIN = 'https://clients2.google.com'

/** The update service's address of the latest CRX3 of a store extension (a redirect to the file). */
export function storeCrxUrl(id: string, chromeVersion: string, origin = STORE_ORIGIN): string {
  const x = new URLSearchParams({ id, uc: '' }).toString()
  return `${origin}/service/update2/crx?${new URLSearchParams({ response: 'redirect', acceptformat: 'crx3', prodversion: chromeVersion, x })}`
}

/** A download that failed on the way (the store did not answer): worth trying again, unlike a `CrxError`. */
export class DownloadError extends Error {}

/**
 * Downloads `url` into memory, at most `limit` bytes, telling `progress` (received, total when known) as it comes, at
 * most every `every` ms (the last chunk always). Aborted by `signal` (rejects with its reason).
 */
export async function download(
  fetchFn: typeof fetch,
  url: string,
  options: { signal?: AbortSignal; progress?: (received: number, total?: number) => void; limit?: number; every?: number } = {}
): Promise<Buffer> {
  const { signal, progress, limit = UNPACK_LIMITS.bytes, every = 150 } = options
  let response: Response
  try {
    response = await fetchFn(url, { signal, redirect: 'follow' })
  } catch (err) {
    if (signal?.aborted) throw signal.reason
    throw new DownloadError('The Chrome Web Store did not answer.', { cause: err })
  }
  if (response.status === 204 || response.status === 404) throw new CrxError('The Chrome Web Store has no extension with that id.')
  if (!response.ok || !response.body) throw new DownloadError('The Chrome Web Store did not answer.')
  const declared = Number(response.headers.get('content-length')) || undefined
  if (declared && declared > limit) throw new CrxError(`The extension is larger than ${Math.round(limit / 1024 / 1024)} MB.`)
  const chunks: Buffer[] = []
  let received = 0
  let told = 0
  const reader = response.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > limit) throw new CrxError(`The extension is larger than ${Math.round(limit / 1024 / 1024)} MB.`)
      chunks.push(Buffer.from(value))
      const now = Date.now()
      if (progress && now - told >= every) {
        told = now
        progress(received, declared)
      }
    }
  } catch (err) {
    void reader.cancel().catch(() => {})
    if (signal?.aborted) throw signal.reason
    if (err instanceof CrxError) throw err
    throw new DownloadError('The download stopped before the end.', { cause: err })
  }
  progress?.(received, declared ?? received)
  return Buffer.concat(chunks)
}
