import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto'
import AdmZip from 'adm-zip'
import { extensionIdOfKey } from './crx'

/**
 * Builds CRX3 files for the tests (and a local update server): a zip of `files`, signed with `key` the way the Chrome
 * Web Store signs, so `readCrx3` checks it as it checks a real download. Never used by the app itself.
 */

export interface TestKey {
  privateKey: KeyObject
  /** DER SubjectPublicKeyInfo. */
  publicKey: Buffer
  id: string
}

/** A new RSA key and the extension id it gives (1024 bits: the tests only need it to sign). */
export function testKey(): TestKey {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 1024 })
  const der = publicKey.export({ type: 'spki', format: 'der' })
  return { privateKey, publicKey: der, id: extensionIdOfKey(der) }
}

function varint(n: number): Buffer {
  const out: number[] = []
  while (n > 0x7f) {
    out.push((n % 128) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return Buffer.from(out)
}

const field = (number: number, value: Buffer) => Buffer.concat([varint(number * 8 + 2), varint(value.length), value])

/** A zip of `files` (name → text or bytes). */
export function testZip(files: Record<string, string | Buffer>): Buffer {
  const zip = new AdmZip()
  for (const [name, data] of Object.entries(files)) zip.addFile(name, Buffer.isBuffer(data) ? data : Buffer.from(data))
  return zip.toBuffer()
}

/**
 * A CRX3 of `zip` signed by `key`. `claimedId`: the id its header says (another one than the key's makes a mismatch);
 * `signWith`: another key signs (a bad signature).
 */
export function testCrx(zip: Buffer, key: TestKey, options: { claimedId?: string; signWith?: TestKey } = {}): Buffer {
  const claimed = options.claimedId ?? key.id
  const crxId = Buffer.from([...claimed].map((c) => (c.charCodeAt(0) - 97).toString(16)).join(''), 'hex')
  const signedHeaderData = field(1, crxId)
  const length = Buffer.alloc(4)
  length.writeUInt32LE(signedHeaderData.length)
  const signer = createSign('sha256')
  signer.update(Buffer.from('CRX3 SignedData\x00', 'latin1'))
  signer.update(length)
  signer.update(signedHeaderData)
  signer.update(zip)
  const signature = signer.sign((options.signWith ?? key).privateKey)
  const header = Buffer.concat([field(2, Buffer.concat([field(1, key.publicKey), field(2, signature)])), field(10000, signedHeaderData)])
  const prefix = Buffer.alloc(12)
  prefix.write('Cr24', 0, 'latin1')
  prefix.writeUInt32LE(3, 4)
  prefix.writeUInt32LE(header.length, 8)
  return Buffer.concat([prefix, header, zip])
}
