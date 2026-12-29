/**
 * The dictation host: the entry of the utility process main forks for the local engine (built to
 * `out/main/dictation-host.cjs` by electron.vite.config.ts, unpacked from app.asar so transcribe-cpp's libraries load
 * from real files). Electron's `process.parentPort` carries the messages; under plain Node (`child_process.fork`, the
 * scripts that try it outside Electron) `process.send` does.
 */
import { errorMessage } from '../../../../../shared/core/errors'
import { createHost, type SpeechLib } from './host'
import type { FromHost, ToHost } from './protocol'

interface ParentPort {
  on(event: 'message', listener: (event: { data: ToHost }) => void): void
  postMessage(message: FromHost): void
}

const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort
const post = (message: FromHost) => {
  if (parentPort) parentPort.postMessage(message)
  else process.send?.(message)
}

/** transcribe-cpp is ESM only: imported, never bundled (its loader finds the native package beside it). */
async function speech(): Promise<SpeechLib> {
  const { TranscribeModel } = await import('transcribe-cpp')
  return {
    loadAsr: (path) => TranscribeModel.load(path),
    loadVad: (path) => TranscribeModel.load(path, { backend: 'cpu' })
  }
}

const host = speech().then((lib) => createHost(lib, post))
// Messages handled one after another, in the order sent (a dictation's audio before its finish), but a cancel at once:
// it stops a finish in progress.
let queue: Promise<void> = Promise.resolve()
const receive = (message: ToHost) => {
  if (message.type === 'cancel') {
    host.then((h) => h.handle(message)).catch(() => {})
    return
  }
  queue = queue.then(async () => {
    try {
      await (await host).handle(message)
    } catch (err) {
      const text = errorMessage(err)
      if ('id' in message) post({ type: 'reply', id: message.id, ok: false, kind: 'load', message: text })
      else post({ type: 'log', message: text })
    }
  })
}
if (parentPort) parentPort.on('message', (event) => receive(event.data))
else process.on('message', (message) => receive(message as ToHost))

host.then(
  () => post({ type: 'ready' }),
  (err: unknown) => post({ type: 'log', message: `transcribe-cpp did not load: ${errorMessage(err)}` })
)
