import { spawn, type ChildProcess } from 'node:child_process'
import type { AppleSpeechStatus, DictationErrorCode } from '../../../shared'
import { dictationError } from '../../../shared'
import type { AppleEngine, EngineSession, EngineStartOptions } from '../../engine'
import { resolveLocale } from './locale'
import { lineSplitter, parseHelperLine, type HelperErrorCode, type HelperMessage } from './protocol'

/** How to run the helper: `command args… status` / `command args… transcribe <locale>`. Undefined: no Apple Speech here. */
export interface HelperLaunch {
  command: string
  args: string[]
}

/** How long `finish` waits for the finalized text after the end of the audio. */
const FINISH_TIMEOUT_MS = 30_000
const STATUS_TIMEOUT_MS = 15_000

const ERROR_CODES: Record<HelperErrorCode, DictationErrorCode> = {
  language: 'language',
  'pack-failed': 'pack-failed',
  unavailable: 'engine-failed',
  failed: 'engine-failed'
}

const UNAVAILABLE: AppleSpeechStatus = { available: false, locales: [] }

/** Apple Speech over the helper's protocol (protocol.ts); `createAppleEngine` (index.ts) finds the helper. */
export function createAppleSpeech(launch: HelperLaunch | undefined): AppleEngine {
  let status: AppleSpeechStatus = UNAVAILABLE
  let refreshed: Promise<void> | undefined
  const listeners = new Set<() => void>()
  const children = new Set<ChildProcess>()

  const changed = () => {
    for (const listener of listeners) listener()
  }
  const setStatus = (next: AppleSpeechStatus) => {
    if (JSON.stringify(next) === JSON.stringify(status)) return
    status = next
    changed()
  }
  const setPack = (pack: AppleSpeechStatus['pack']) => {
    const { pack: _old, ...rest } = status
    setStatus(pack ? { ...rest, pack } : rest)
  }

  function run(args: string[]): ChildProcess {
    const child = spawn(launch!.command, [...launch!.args, ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    children.add(child)
    child.on('exit', () => children.delete(child))
    child.on('error', () => children.delete(child))
    // The helper may go away mid-write (killed, crashed): its exit says what happened.
    child.stdin?.on('error', () => {})
    return child
  }

  function readStatus(): Promise<HelperMessage | undefined> {
    return new Promise((resolve) => {
      let found: HelperMessage | undefined
      const child = run(['status'])
      child.stdin?.end()
      const timer = setTimeout(() => child.kill(), STATUS_TIMEOUT_MS)
      child.stdout?.on(
        'data',
        lineSplitter((line) => {
          const message = parseHelperLine(line)
          if (message?.type === 'status') found = message
        })
      )
      const done = () => {
        clearTimeout(timer)
        resolve(found)
      }
      child.on('error', done)
      child.on('close', done)
    })
  }

  async function refresh(): Promise<void> {
    if (!launch) return
    const message = await readStatus()
    if (message?.type !== 'status' || !message.available) return setStatus({ ...UNAVAILABLE, ...(status.pack && { pack: status.pack }) })
    setStatus({
      available: true,
      locales: message.locales,
      ...(message.systemLocale && { systemLocale: message.systemLocale }),
      ...(status.pack && { pack: status.pack })
    })
  }

  async function start({ language, onPartial }: EngineStartOptions): Promise<EngineSession> {
    if (!launch) throw dictationError('engine-failed')
    if (!refreshed) refreshed = refresh()
    await refreshed
    if (!status.available) throw dictationError('engine-failed')
    const locale = resolveLocale(language, status.locales, status.systemLocale)
    if (!locale) throw dictationError('language')

    const child = run(['transcribe', locale])
    let stopped = false
    let lastPartial = ''
    let failure: HelperMessage & { type: 'error' } | undefined
    let final: string | undefined
    let ready: (() => void) | undefined
    let finished: ((text: string) => void) | undefined
    let ended: ((error: Error) => void) | undefined
    let used = locale

    const errorOf = () => dictationError(failure ? ERROR_CODES[failure.code] ?? 'engine-failed' : 'engine-failed')

    child.stdout?.on(
      'data',
      lineSplitter((line) => {
        const message = parseHelperLine(line)
        if (!message || stopped) return
        switch (message.type) {
          case 'locale':
            used = message.locale
            break
          case 'pack':
            setPack({ locale: used, state: 'downloading', progress: Math.max(0, Math.min(1, message.progress)) })
            break
          case 'ready':
            if (status.pack?.locale === used) setPack(undefined)
            ready?.()
            break
          case 'partial':
            if (message.text !== lastPartial) {
              lastPartial = message.text
              onPartial(message.text)
            }
            break
          case 'final':
            final = message.text
            finished?.(message.text)
            break
          case 'error':
            failure = message
            if (message.code === 'pack-failed') setPack({ locale: used, state: 'failed', error: message.message })
            break
        }
      })
    )
    const exitPromise = new Promise<void>((resolve) => {
      child.on('error', () => resolve())
      child.on('close', () => resolve())
    })

    // Until the helper listens (after fetching the speech pack, if it had to), or fails.
    try {
      await new Promise<void>((resolve, reject) => {
        ready = resolve
        void exitPromise.then(() => reject(errorOf()))
      })
    } catch (error) {
      if (status.pack?.locale === used && status.pack.state === 'downloading') setPack(undefined)
      throw error
    }
    ready = undefined

    return {
      feed(pcm) {
        if (stopped || !child.stdin?.writable) return
        // A copy: the caller may reuse its buffer before the pipe takes this one.
        child.stdin.write(Buffer.from(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)))
      },
      finish() {
        if (stopped) return Promise.reject(dictationError('engine-failed'))
        return new Promise<string>((resolve, reject) => {
          if (final !== undefined) return resolve(final)
          const timer = setTimeout(() => {
            child.kill()
            reject(dictationError('engine-failed'))
          }, FINISH_TIMEOUT_MS)
          finished = (text) => {
            clearTimeout(timer)
            resolve(text)
          }
          ended = (error) => {
            clearTimeout(timer)
            reject(error)
          }
          void exitPromise.then(() => {
            if (final !== undefined) finished?.(final)
            else ended?.(errorOf())
          })
          child.stdin?.end()
        }).finally(() => {
          stopped = true
        })
      },
      cancel() {
        stopped = true
        child.kill()
      }
    }
  }

  return {
    status: () => status,
    refresh: () => (refreshed = refresh()),
    start,
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose() {
      for (const child of children) child.kill()
      children.clear()
      listeners.clear()
    }
  }
}
