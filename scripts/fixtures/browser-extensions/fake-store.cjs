// A loopback stand-in for Google's update service, for `pnpm try` checks of store extensions and their updates
// (docs/architecture/browser-extensions-plan.md, wave 2). Each extension is a folder packed into a CRX3 signed with a key
// made for the run, served as the store serves it; launch the app with RENSHI_EXTENSION_STORE=<origin> (loopback only).
//
//   const { startFakeStore } = require('./fake-store.cjs')
//   const store = await startFakeStore()
//   const id = store.publish(folder)                                   // 1.0.0 as its manifest says
//   store.publish(folder, { version: '1.1.0', permissions: [...] })     // an update: the manifest patched
//   env.RENSHI_EXTENSION_STORE = store.origin; …; await store.close()
const { createHash, createSign, generateKeyPairSync } = require('node:crypto')
const { readdirSync, readFileSync, statSync } = require('node:fs')
const { createServer } = require('node:http')
const { join, relative, sep } = require('node:path')
const AdmZip = require('adm-zip')

const idOf = (der) =>
  [...createHash('sha256').update(der).digest().subarray(0, 16).toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')

function varint(n) {
  const out = []
  while (n > 0x7f) {
    out.push((n % 128) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return Buffer.from(out)
}
const field = (number, value) => Buffer.concat([varint(number * 8 + 2), varint(value.length), value])

function files(folder, at = folder) {
  return readdirSync(at).flatMap((name) => {
    const path = join(at, name)
    return statSync(path).isDirectory() ? files(folder, path) : [relative(folder, path).split(sep).join('/')]
  })
}

/** A CRX3 of `folder`, its manifest patched with `patch`, signed by `key` (as the store signs, crx_id = its id). */
function pack(folder, patch, key) {
  const zip = new AdmZip()
  for (const name of files(folder)) {
    let data = readFileSync(join(folder, name))
    if (name === 'manifest.json') data = Buffer.from(JSON.stringify({ ...JSON.parse(data.toString('utf8')), ...patch }, null, 2))
    zip.addFile(name, data)
  }
  const archive = zip.toBuffer()
  const crxId = Buffer.from([...key.id].map((c) => (c.charCodeAt(0) - 97).toString(16)).join(''), 'hex')
  const signedHeaderData = field(1, crxId)
  const length = Buffer.alloc(4)
  length.writeUInt32LE(signedHeaderData.length)
  const signer = createSign('sha256')
  for (const part of [Buffer.from('CRX3 SignedData\x00', 'latin1'), length, signedHeaderData, archive]) signer.update(part)
  const header = Buffer.concat([field(2, Buffer.concat([field(1, key.der), field(2, signer.sign(key.privateKey))])), field(10000, signedHeaderData)])
  const prefix = Buffer.alloc(12)
  prefix.write('Cr24', 0, 'latin1')
  prefix.writeUInt32LE(3, 4)
  prefix.writeUInt32LE(header.length, 8)
  return Buffer.concat([prefix, header, archive])
}

async function startFakeStore() {
  const keys = new Map() // folder -> key
  const served = new Map() // id -> { crx, version }
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/service/update2/crx') {
      const id = new URLSearchParams(url.searchParams.get('x') ?? '').get('id')
      const found = served.get(id)
      if (!found) return res.writeHead(404).end('Not found')
      res.writeHead(200, { 'content-type': 'application/x-chrome-extension', 'content-length': found.crx.length })
      return res.end(found.crx)
    }
    if (url.pathname === '/service/update2/json' && req.method === 'POST') {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        const apps = (JSON.parse(body).request?.app ?? []).map(({ appid }) => {
          const found = served.get(appid)
          return found ? { appid, updatecheck: { status: 'ok', manifest: { version: found.version } } } : { appid, updatecheck: { status: 'noupdate' } }
        })
        res.writeHead(200, { 'content-type': 'application/json' }).end(`)]}'\n${JSON.stringify({ response: { app: apps } })}`)
      })
      return
    }
    res.writeHead(404).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    /** Serves `folder` (its manifest patched with `patch`) as the latest version of its extension; its id. */
    publish(folder, patch = {}) {
      let key = keys.get(folder)
      if (!key) {
        const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
        const der = pair.publicKey.export({ type: 'spki', format: 'der' })
        keys.set(folder, (key = { privateKey: pair.privateKey, der, id: idOf(der) }))
      }
      const manifest = { ...JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')), ...patch }
      served.set(key.id, { crx: pack(folder, patch, key), version: manifest.version })
      return key.id
    },
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

module.exports = { startFakeStore }
