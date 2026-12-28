import { join } from 'node:path'
import { errorMessage } from '../../../../../shared/core/errors'
import { dictationError } from '../../../shared'
import type { EngineSession, LocalEngine, ModelStore } from '../../engine'
import { DICTATION_HOST, type FromHost, type ToHost } from './protocol'

/** The dictation host process, as main drives it: Electron's `utilityProcess`, or a stand-in in tests. */
export interface HostProcess {
  post(message: ToHost): void
  onMessage(listener: (message: FromHost) => void): void
  onExit(listener: (code: number) => void): void
  kill(): void
}

export interface LocalEngineHost {
  store: ModelStore
  /** The folder of main's bundle (`out/main`, inside app.asar once packaged): the utility process's script is built there. */
  mainDir: string
  /** Starts the host process on `entry` (default: `utilityProcess.fork`). */
  spawn?: (entry: string) => HostProcess | Promise<HostProcess>
  /** With no dictation for this long the process stops, and the model with it. Default 5 minutes. */
  idleMs?: number
  log?: (message: string) => void
}

export const IDLE_TIMEOUT = 5 * 60_000

/** Inside a packaged build the host is in `app.asar.unpacked` (electron-builder.yml `asarUnpack`): a real file. */
const unpackedPath = (path: string) => path.replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')

async function utilitySpawn(entry: string): Promise<HostProcess> {
  const { utilityProcess } = await import('electron')
  const child = utilityProcess.fork(entry, [], { serviceName: 'Renshi Dictation', stdio: 'pipe' })
  const logs = (chunk: Buffer) => console.warn(`[dictation] ${chunk.toString().trimEnd()}`)
  child.stdout?.on('data', logs)
  child.stderr?.on('data', logs)
  return {
    post: (message) => child.postMessage(message),
    onMessage: (listener) => child.on('message', listener),
    onExit: (listener) => child.on('exit', listener),
    kill: () => child.kill()
  }
}

interface Running {
  proc: HostProcess
  pending: Map<number, { resolve: (text: string | undefined) => void; reject: (err: Error) => void }>
  exited: boolean
}

interface Active {
  session: number
  onPartial(text: string): void
  done: boolean
}

/**
 * transcribe-cpp in a utility process of its own (`host-entry.ts`), so a 700 MB model never loads in main: started on
 * the first dictation, the model kept loaded for the next one, stopped after `idleMs` with none and on `dispose`.
 * Protocol: `protocol.ts`. A process that dies fails its dictation (`engine-failed`); the next start forks another.
 */
export function createLocalEngine(host: LocalEngineHost): LocalEngine {
  const spawn = host.spawn ?? utilitySpawn
  const idleMs = host.idleMs ?? IDLE_TIMEOUT
  const log = host.log ?? ((message: string) => console.log(`[dictation] ${message}`))
  const entry = unpackedPath(join(host.mainDir, DICTATION_HOST))
  let running: Promise<Running> | undefined
  let active: Active | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  let nextId = 1
  let nextSession = 1

  function processRunning(): Promise<Running> {
    running ??= Promise.resolve(spawn(entry)).then((proc) => {
      const run: Running = { proc, pending: new Map(), exited: false }
      proc.onMessage((message) => {
        if (message.type === 'reply') {
          const waiting = run.pending.get(message.id)
          run.pending.delete(message.id)
          if (!waiting) return
          if (message.ok) waiting.resolve(message.text)
          else {
            log(`${message.kind === 'load' ? 'the model did not load' : 'transcription failed'}: ${message.message}`)
            waiting.reject(dictationError('engine-failed'))
          }
        } else if (message.type === 'partial') {
          if (active && !active.done && active.session === message.session) active.onPartial(message.text)
        } else if (message.type === 'log') log(message.message)
      })
      proc.onExit((code) => {
        run.exited = true
        if (code) log(`the dictation process stopped (code ${code})`)
        for (const waiting of run.pending.values()) waiting.reject(dictationError('engine-failed'))
        run.pending.clear()
        if (running === started) running = undefined
      })
      return run
    })
    const started = running
    // A spawn that failed is tried again on the next start.
    started.catch(() => {
      if (running === started) running = undefined
    })
    return started
  }

  function request(run: Running, message: ToHost & { id: number }): Promise<string | undefined> {
    if (run.exited) return Promise.reject(dictationError('engine-failed'))
    return new Promise((resolve, reject) => {
      run.pending.set(message.id, { resolve, reject })
      run.proc.post(message)
    })
  }

  const stopIdle = () => {
    if (idle) clearTimeout(idle)
    idle = undefined
  }
  /** After a dictation: the process (and its model) goes once nothing used it for `idleMs`. */
  const armIdle = () => {
    stopIdle()
    idle = setTimeout(() => {
      idle = undefined
      if (active && !active.done) return
      void stopProcess()
    }, idleMs)
    idle.unref?.()
  }

  async function stopProcess() {
    const was = running
    running = undefined
    if (!was) return
    const run = await was.catch(() => undefined)
    if (run && !run.exited) run.proc.kill()
  }

  const end = (a: Active) => {
    a.done = true
    if (active === a) active = undefined
    armIdle()
  }

  return {
    async start(model, options) {
      const modelPath = host.store.path(model)
      if (!modelPath) throw dictationError(host.store.status()[model]?.state === 'damaged' ? 'model-damaged' : 'model-missing')
      stopIdle()
      let run: Running
      try {
        run = await processRunning()
      } catch (err) {
        log(`the dictation process did not start: ${errorMessage(err)}`)
        throw dictationError('engine-failed')
      }
      // One dictation at a time: the orchestrator refuses a second one (busy); a leftover is dropped.
      if (active && !active.done) {
        run.proc.post({ type: 'cancel', session: active.session })
        end(active)
      }
      const a: Active = { session: nextSession++, onPartial: options.onPartial, done: false }
      active = a
      try {
        await request(run, { type: 'begin', id: nextId++, session: a.session, modelPath, vadPath: host.store.vadPath(), language: options.language })
      } catch (err) {
        end(a)
        throw err
      }
      // Cancelled while the model loaded.
      if (a.done) run.proc.post({ type: 'cancel', session: a.session })

      const session: EngineSession = {
        feed(pcm) {
          if (a.done || run.exited) return
          run.proc.post({ type: 'audio', session: a.session, pcm })
        },
        async finish() {
          if (a.done) return ''
          try {
            return (await request(run, { type: 'finish', id: nextId++, session: a.session })) ?? ''
          } finally {
            end(a)
          }
        },
        cancel() {
          if (a.done) return
          if (!run.exited) run.proc.post({ type: 'cancel', session: a.session })
          end(a)
        }
      }
      return session
    },

    dispose() {
      stopIdle()
      if (active) active.done = true
      active = undefined
      void stopProcess()
    }
  }
}
