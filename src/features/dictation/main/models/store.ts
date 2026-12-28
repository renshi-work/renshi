import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { errorMessage } from '../../../../shared/core/errors'
import { SPEECH_MODELS, VAD_FILE, fileUrl, speechModel, type ModelStatus, type PinnedFile, type SpeechModelId } from '../../shared'
import type { ModelStore } from '../engine'

export interface ModelStoreHost {
  /** Where the models live: the data folder's `speech/models/`. */
  dir: string
  /** Injected in tests. */
  fetch?: typeof fetch
  /** How often a download's progress is reported, at most (ms). Default 250. */
  progressEvery?: number
  /** Small stand-ins for the pinned files, in tests. */
  files?: { models?: Partial<Record<SpeechModelId, PinnedFile>>; vad?: PinnedFile }
}

/** What `<file>.verified` holds: the pinned file it vouches for, so a new pin is checked again. */
interface Marker {
  sha256: string
  size: number
}

const PART = '.part'
const MARKER = '.verified'

/** Bytes of a file, or -1 when it is not there. */
function sizeOf(path: string): number {
  try {
    return statSync(path).size
  } catch {
    return -1
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/**
 * The downloaded models on disk. A model is `<dir>/<filename>`, downloaded to `<filename>.part` (resumed with an HTTP
 * Range), checked against its pinned size and SHA-256, then renamed and vouched for by `<filename>.verified`, so a
 * launch only compares sizes instead of hashing 700 MB again. Silero VAD comes along with the first model.
 *
 * `download` resolves once the model is ready or its download was cancelled, and rejects when it failed (its status
 * says `failed` too). One download per model at a time (a second call joins it); several models may download at once.
 */
export function createModelStore(host: ModelStoreHost): ModelStore {
  const doFetch = host.fetch ?? fetch
  const every = host.progressEvery ?? 250
  const listeners = new Set<() => void>()
  const statuses = new Map<SpeechModelId, ModelStatus>()
  const running = new Map<SpeechModelId, { promise: Promise<void>; abort: AbortController }>()
  let vadRun: Promise<void> | undefined

  const pinnedOf = (model: SpeechModelId) => host.files?.models?.[model] ?? speechModel(model).file
  const vadFile = host.files?.vad ?? VAD_FILE
  const file = (pinned: PinnedFile) => join(host.dir, pinned.filename)
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  const set = (model: SpeechModelId, status: ModelStatus) => {
    statuses.set(model, status)
    emit()
  }

  function readMarker(pinned: PinnedFile): Marker | undefined {
    try {
      // Sync on purpose: status() and path() are, and the marker is a few bytes.
      const marker = JSON.parse(readFileSync(file(pinned) + MARKER, 'utf8')) as Marker
      return typeof marker.sha256 === 'string' && typeof marker.size === 'number' ? marker : undefined
    } catch {
      return undefined
    }
  }
  const vouched = (pinned: PinnedFile) => {
    const marker = readMarker(pinned)
    return marker?.sha256 === pinned.sha256 && marker.size === pinned.size
  }
  /** Ready on disk: the right size and vouched for. */
  const ready = (pinned: PinnedFile) => sizeOf(file(pinned)) === pinned.size && vouched(pinned)

  /** What the disk says, for a model with no download running. */
  function fromDisk(pinned: PinnedFile): ModelStatus | 'unchecked' {
    const size = sizeOf(file(pinned))
    if (size < 0) return vouched(pinned) ? { state: 'damaged' } : { state: 'absent' }
    if (size !== pinned.size) return { state: 'damaged' }
    return vouched(pinned) ? { state: 'ready' } : 'unchecked'
  }

  /** Hashes a file that is there without its marker (copied in by hand, or a crash before the marker): ready or damaged. */
  async function check(pinned: PinnedFile): Promise<boolean> {
    try {
      if ((await sha256Of(file(pinned))) !== pinned.sha256) return false
      await writeMarker(pinned)
      return true
    } catch {
      return false
    }
  }

  const writeMarker = (pinned: PinnedFile) =>
    writeFile(file(pinned) + MARKER, JSON.stringify({ sha256: pinned.sha256, size: pinned.size } satisfies Marker))

  // At launch: what is on disk. A file without its marker shows absent until hashed in the background.
  for (const model of SPEECH_MODELS) {
    const found = fromDisk(pinnedOf(model.id))
    statuses.set(model.id, found === 'unchecked' ? { state: 'absent' } : found)
    if (found === 'unchecked') {
      void check(pinnedOf(model.id)).then((ok) => {
        if (!running.has(model.id)) set(model.id, ok ? { state: 'ready' } : { state: 'damaged' })
      })
    }
  }

  /**
   * Fetches `pinned` into `<file>.part` from where it stopped, checks it and renames it into place. `onProgress` gets the
   * bytes on disk so far. Throws on a network, disk or checksum failure (a bad file is deleted), and `AbortError` on cancel.
   */
  async function fetchFile(pinned: PinnedFile, signal: AbortSignal, onProgress: (received: number) => void): Promise<void> {
    await mkdir(host.dir, { recursive: true })
    const target = file(pinned)
    const part = target + PART
    let have = Math.max(0, sizeOf(part))
    if (have > pinned.size) {
      await rm(part, { force: true })
      have = 0
    }
    if (have < pinned.size) {
      const res = await doFetch(fileUrl(pinned), { signal, headers: have ? { Range: `bytes=${have}-` } : {} })
      if (res.status === 416 && have) {
        // The server has nothing past what we have: check it as it is.
      } else if (!res.ok || !res.body) {
        throw new Error(`The download failed (HTTP ${res.status}).`)
      } else {
        // A server that ignores the Range sends the whole file again.
        if (res.status !== 206) have = 0
        const handle = await open(part, have ? 'a' : 'w')
        try {
          onProgress(have)
          for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
            if (have + chunk.length > pinned.size) throw new Error('The download is larger than expected.')
            await handle.write(chunk)
            have += chunk.length
            onProgress(have)
          }
        } finally {
          await handle.close()
        }
      }
    }
    signal.throwIfAborted()
    const size = (await stat(part)).size
    if (size !== pinned.size) throw new Error(`The download stopped early (${size} of ${pinned.size} bytes).`)
    if ((await sha256Of(part)) !== pinned.sha256) {
      await rm(part, { force: true })
      throw new Error('The downloaded file is damaged (its checksum does not match).')
    }
    // Vouched for before it takes the name: a crash in between leaves a full .part, checked again on the next download.
    await writeMarker(pinned)
    await rename(part, target)
  }

  /** Silero VAD, once for every model that needs it. */
  function ensureVad(signal: AbortSignal): Promise<void> {
    if (ready(vadFile)) return Promise.resolve()
    vadRun ??= fetchFile(vadFile, new AbortController().signal, () => {}).finally(() => {
      vadRun = undefined
    })
    const run = vadRun
    // A cancelled model stops waiting; the VAD's few bytes finish for the next one.
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
      run.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
    })
  }

  async function run(model: SpeechModelId, abort: AbortController): Promise<void> {
    const pinned = pinnedOf(model)
    const total = pinned.size
    let last = 0
    const progress = (received: number, force = false) => {
      const now = Date.now()
      if (!force && now - last < every) return
      last = now
      set(model, { state: 'downloading', received, total })
    }
    progress(Math.max(0, sizeOf(file(pinned) + PART)), true)
    try {
      await ensureVad(abort.signal)
      const found = fromDisk(pinned)
      if (found !== 'unchecked' && found.state === 'ready') {
        set(model, found)
        return
      }
      // A file there without its marker: kept when its hash is right, else fetched again.
      if (found === 'unchecked' && (await check(pinned))) {
        set(model, { state: 'ready' })
        return
      }
      await rm(file(pinned), { force: true })
      await rm(file(pinned) + MARKER, { force: true })
      await fetchFile(pinned, abort.signal, (received) => progress(received))
      set(model, { state: 'ready' })
    } catch (err) {
      if (abort.signal.aborted) {
        // Cancelled (or removed): the .part stays for a resume.
        if (statuses.get(model)?.state === 'downloading') set(model, { state: 'absent' })
        return
      }
      set(model, { state: 'failed', error: errorMessage(err) })
      throw err
    }
  }

  return {
    status() {
      const out = {} as Record<SpeechModelId, ModelStatus>
      for (const model of SPEECH_MODELS) {
        let status = statuses.get(model.id) ?? { state: 'absent' }
        // A ready file deleted or truncated since.
        if (status.state === 'ready' && sizeOf(file(pinnedOf(model.id))) !== pinnedOf(model.id).size) {
          status = { state: 'damaged' }
          statuses.set(model.id, status)
        }
        out[model.id] = status
      }
      return out
    },

    download(model) {
      const current = running.get(model)
      if (current) return current.promise
      const abort = new AbortController()
      const promise = run(model, abort).finally(() => {
        if (running.get(model)?.abort === abort) running.delete(model)
      })
      running.set(model, { promise, abort })
      return promise
    },

    cancel(model) {
      running.get(model)?.abort.abort()
    },

    async remove(model) {
      const current = running.get(model)
      if (current) {
        current.abort.abort()
        await current.promise.catch(() => {})
      }
      const target = file(pinnedOf(model))
      await rm(target + MARKER, { force: true })
      // Retried: on Windows the file stays locked a moment after the dictation process that had it loaded stops.
      await rm(target, { force: true, maxRetries: 5, retryDelay: 200 })
      await rm(target + PART, { force: true })
      set(model, { state: 'absent' })
    },

    path(model) {
      const pinned = pinnedOf(model)
      return statuses.get(model)?.state === 'ready' && ready(pinned) ? file(pinned) : undefined
    },

    vadPath() {
      return ready(vadFile) ? file(vadFile) : undefined
    },

    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
