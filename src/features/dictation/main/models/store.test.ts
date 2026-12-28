import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PinnedFile, SpeechModelId } from '../../shared'
import { createModelStore, type ModelStoreHost } from './store'

const MODEL: SpeechModelId = 'canary-180m-flash'
const OTHER: SpeechModelId = 'cohere-transcribe-2-nano'

function pinned(name: string, bytes: Buffer): PinnedFile {
  return { repo: 'test/repo', revision: 'abc', filename: name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}

/** Serves the files by name, honouring Range; `stall` pauses a body after that many bytes until `release()`. */
function fileServer(files: Record<string, Buffer>) {
  const requests: { name: string; range?: string }[] = []
  let stallAt: number | undefined
  let release: (() => void) | undefined
  const server: Server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? '').split('/').pop() ?? '')
    const body = files[name]
    requests.push({ name, range: req.headers.range })
    if (!body) {
      res.writeHead(404).end()
      return
    }
    let start = 0
    const range = /bytes=(\d+)-/.exec(req.headers.range ?? '')
    if (range) {
      start = Number(range[1])
      if (start >= body.length) {
        res.writeHead(416).end()
        return
      }
      res.writeHead(206, { 'content-length': body.length - start, 'content-range': `bytes ${start}-${body.length - 1}/${body.length}` })
    } else res.writeHead(200, { 'content-length': body.length })
    const rest = body.subarray(start)
    if (stallAt !== undefined && stallAt < rest.length) {
      res.write(rest.subarray(0, stallAt))
      release = () => res.end(rest.subarray(stallAt))
      req.on('close', () => res.destroy())
      return
    }
    res.end(rest)
  })
  return {
    requests,
    stall(at: number | undefined) {
      stallAt = at
    },
    release: () => release?.(),
    async listen() {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      return (server.address() as AddressInfo).port
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const until = async (check: () => boolean, ms = 5000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('createModelStore', () => {
  let dir: string
  let modelBytes: Buffer
  let vadBytes: Buffer
  let otherBytes: Buffer
  let server: ReturnType<typeof fileServer>
  let host: ModelStoreHost

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'renshi-models-'))
    modelBytes = randomBytes(300_000)
    vadBytes = randomBytes(2_000)
    otherBytes = randomBytes(50_000)
    server = fileServer({ 'model.gguf': modelBytes, 'vad.gguf': vadBytes, 'other.gguf': otherBytes })
    const port = await server.listen()
    // Every pinned URL is sent to the local server, by file name.
    const local: typeof fetch = (url, init) => fetch(`http://127.0.0.1:${port}/${String(url).split('/').pop()}`, init)
    host = {
      dir,
      fetch: local,
      progressEvery: 0,
      files: { models: { [MODEL]: pinned('model.gguf', modelBytes), [OTHER]: pinned('other.gguf', otherBytes) }, vad: pinned('vad.gguf', vadBytes) }
    }
  })

  afterEach(async () => {
    server.release()
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('downloads the model and Silero VAD, verifies them and marks them', async () => {
    const store = createModelStore(host)
    expect(store.status()[MODEL]).toEqual({ state: 'absent' })
    const seen: string[] = []
    store.onChange(() => seen.push(store.status()[MODEL].state))
    await store.download(MODEL)
    expect(store.status()[MODEL]).toEqual({ state: 'ready' })
    expect(readFileSync(store.path(MODEL)!)).toEqual(modelBytes)
    expect(readFileSync(store.vadPath()!)).toEqual(vadBytes)
    expect(existsSync(join(dir, 'model.gguf.verified'))).toBe(true)
    expect(existsSync(join(dir, 'model.gguf.part'))).toBe(false)
    expect(seen).toContain('downloading')
    expect(server.requests.map((r) => r.name)).toEqual(['vad.gguf', 'model.gguf'])
    // A second launch trusts the marker: nothing fetched, ready at once.
    const again = createModelStore(host)
    expect(again.status()[MODEL]).toEqual({ state: 'ready' })
    expect(again.path(MODEL)).toBe(join(dir, 'model.gguf'))
  })

  it('resumes from the .part file with an HTTP Range', async () => {
    writeFileSync(join(dir, 'model.gguf.part'), modelBytes.subarray(0, 120_000))
    const store = createModelStore(host)
    await store.download(MODEL)
    expect(server.requests.find((r) => r.name === 'model.gguf')?.range).toBe('bytes=120000-')
    expect(readFileSync(store.path(MODEL)!)).toEqual(modelBytes)
  })

  it('cancel keeps the .part, and the next download resumes from it', async () => {
    const store = createModelStore(host)
    server.stall(100_000)
    const running = store.download(MODEL)
    await until(() => {
      const s = store.status()[MODEL]
      return s.state === 'downloading' && s.received >= 100_000
    })
    store.cancel(MODEL)
    await running
    expect(store.status()[MODEL]).toEqual({ state: 'absent' })
    expect(statSync(join(dir, 'model.gguf.part')).size).toBe(100_000)
    server.stall(undefined)
    await store.download(MODEL)
    expect(server.requests.filter((r) => r.name === 'model.gguf').map((r) => r.range)).toEqual([undefined, 'bytes=100000-'])
    expect(store.status()[MODEL]).toEqual({ state: 'ready' })
    expect(readFileSync(store.path(MODEL)!)).toEqual(modelBytes)
  })

  it('fails on a checksum mismatch and drops the bad file', async () => {
    const wrong = { ...host.files!.models![MODEL]!, sha256: '0'.repeat(64) }
    const store = createModelStore({ ...host, files: { ...host.files, models: { [MODEL]: wrong } } })
    await expect(store.download(MODEL)).rejects.toThrow(/checksum/)
    expect(store.status()[MODEL]).toMatchObject({ state: 'failed', error: expect.stringMatching(/checksum/) })
    expect(existsSync(join(dir, 'model.gguf.part'))).toBe(false)
    expect(store.path(MODEL)).toBeUndefined()
  })

  it('fails on an HTTP error', async () => {
    const missing = { ...host.files!.models![MODEL]!, filename: 'nothing.gguf' }
    const store = createModelStore({ ...host, files: { ...host.files, models: { [MODEL]: missing } } })
    await expect(store.download(MODEL)).rejects.toThrow(/HTTP 404/)
    expect(store.status()[MODEL]).toMatchObject({ state: 'failed' })
  })

  it('joins a second download of the same model, and runs two models at once', async () => {
    const store = createModelStore(host)
    const a = store.download(MODEL)
    expect(store.download(MODEL)).toBe(a)
    await Promise.all([a, store.download(OTHER)])
    expect(store.status()[MODEL].state).toBe('ready')
    expect(store.status()[OTHER].state).toBe('ready')
    expect(server.requests.filter((r) => r.name === 'vad.gguf')).toHaveLength(1)
    expect(server.requests.filter((r) => r.name === 'model.gguf')).toHaveLength(1)
  })

  it('remove deletes the file and its marker', async () => {
    const store = createModelStore(host)
    await store.download(MODEL)
    await store.remove(MODEL)
    expect(store.status()[MODEL]).toEqual({ state: 'absent' })
    expect(existsSync(join(dir, 'model.gguf'))).toBe(false)
    expect(existsSync(join(dir, 'model.gguf.verified'))).toBe(false)
    expect(store.path(MODEL)).toBeUndefined()
    // Silero stays for the other models.
    expect(store.vadPath()).toBeDefined()
  })

  it('remove during a download stops it and deletes the .part', async () => {
    const store = createModelStore(host)
    server.stall(50_000)
    const running = store.download(MODEL)
    await until(() => existsSync(join(dir, 'model.gguf.part')) && statSync(join(dir, 'model.gguf.part')).size >= 50_000)
    await store.remove(MODEL)
    await running
    expect(store.status()[MODEL]).toEqual({ state: 'absent' })
    expect(existsSync(join(dir, 'model.gguf.part'))).toBe(false)
  })

  it('reports a ready file deleted or truncated since as damaged', async () => {
    const store = createModelStore(host)
    await store.download(MODEL)
    truncateSync(join(dir, 'model.gguf'), 10)
    expect(store.status()[MODEL]).toEqual({ state: 'damaged' })
    expect(store.path(MODEL)).toBeUndefined()
    // At the next launch: the marker without its file is damaged too.
    rmSync(join(dir, 'model.gguf'))
    expect(createModelStore(host).status()[MODEL]).toEqual({ state: 'damaged' })
    // Downloading again repairs it.
    await store.download(MODEL)
    expect(store.status()[MODEL]).toEqual({ state: 'ready' })
  })

  it('hashes a file found without its marker: ready when right, damaged when not', async () => {
    writeFileSync(join(dir, 'model.gguf'), modelBytes)
    const good = createModelStore(host)
    await until(() => good.status()[MODEL].state === 'ready')
    expect(existsSync(join(dir, 'model.gguf.verified'))).toBe(true)

    rmSync(join(dir, 'model.gguf.verified'))
    const bad = Buffer.from(modelBytes)
    bad[0] ^= 0xff
    writeFileSync(join(dir, 'model.gguf'), bad)
    const store = createModelStore(host)
    await until(() => store.status()[MODEL].state === 'damaged')
    // A download replaces it.
    await store.download(MODEL)
    expect(readFileSync(store.path(MODEL)!)).toEqual(modelBytes)
  })
})
