import { errorMessage } from '../../../../../shared/core/errors'
import { Recording, closedPhrases, finalPieces, joinTexts, SAMPLE_RATE, type Span } from './audio'
import type { FromHost, ToHost } from './protocol'

/**
 * The dictation host's logic, inside the utility process (`host-entry.ts` gives it transcribe-cpp; tests a fake): the
 * model kept loaded between dictations, Silero scoring the audio as it comes, each phrase transcribed when a pause
 * closes it (and the open one previewed now and then) for the live text, and one accurate pass over the whole
 * recording at `finish`.
 */

/** What the host uses of transcribe-cpp's `TranscribeModel` (an ASR model). */
export interface AsrModel {
  createSession(opts?: { nThreads?: number }): AsrSession
  readonly capabilities: { languages: string[] }
  readonly backend: string
  /** `pnc`: punctuation and capitals can be turned off (Canary). */
  supports(feature: 'pnc'): boolean
  dispose(): void
}
export interface AsrSession {
  run(pcm: Float32Array, opts?: { language?: string; signal?: AbortSignal; pnc?: 'off' }): Promise<{ text: string }>
  dispose(): void
}
/** And of a Silero VAD model. */
export interface VadModel {
  createVadSession(opts?: { nThreads?: number }): VadSession
  readonly vadInfo: { sampleRate: number; frameSamples: number }
  dispose(): void
}
export interface VadSession {
  streamFeed(pcm: Float32Array): Promise<{ firstFrame: number; probs: number[] }>
  streamFlush(): Promise<{ firstFrame: number; probs: number[] }>
  streamReset(): Promise<void>
  dispose(): void
}
export interface SpeechLib {
  loadAsr(path: string): Promise<AsrModel>
  /** On the CPU: Silero is tiny and the GPU is the model's. */
  loadVad(path: string): Promise<VadModel>
}

/** The open phrase is transcribed again once it has this much new audio (when nothing else waits). */
const PREVIEW_EVERY = SAMPLE_RATE
/** Under this, a piece the model refuses as too long is not split further. */
const MIN_SPLIT = 4_000
/** The silence put before and after a clip the model heard nothing in, for its second try. */
const RETRY_SILENCE = SAMPLE_RATE / 2

const withSilence = (pcm: Float32Array) => {
  const out = new Float32Array(pcm.length + 2 * RETRY_SILENCE)
  out.set(pcm, RETRY_SILENCE)
  return out
}

interface Dictation {
  session: number
  language?: string
  rec: Recording
  useVad: boolean
  /** Where the open phrase starts. */
  from: number
  /** Closed phrases waiting for the model. */
  waiting: Span[]
  /** The closed phrases' texts. */
  texts: string[]
  /** The open phrase's preview, and the samples it covered. */
  tail: string
  previewed: number
  sent: string
  /** Silero's calls, in order. */
  vadQueue: Promise<void>
  /** The live transcription in flight. */
  live?: Promise<void>
  abort: AbortController
  ended: boolean
}

const tooLong = (err: unknown) => {
  const name = (err as { constructor?: { name?: string } })?.constructor?.name
  return name === 'OutputTruncated' || name === 'OutputRepetition' || name === 'InputTooLong'
}

export function createHost(lib: SpeechLib, post: (message: FromHost) => void) {
  let asr: { path: string; model: AsrModel; session?: AsrSession } | undefined
  let vad: { path: string; model: VadModel; session: VadSession } | undefined
  let current: Dictation | undefined
  const log = (message: string) => post({ type: 'log', message })

  const asrSession = () => {
    if (!asr) throw new Error('No model loaded.')
    return (asr.session ??= asr.model.createSession())
  }
  /** A session whose run failed or was stopped is not trusted with the next one. */
  const dropSession = () => {
    asr?.session?.dispose()
    if (asr) asr.session = undefined
  }

  async function loadAsr(path: string) {
    if (asr?.path === path) return
    current = undefined
    dropSession()
    asr?.model.dispose()
    asr = undefined
    const started = Date.now()
    const model = await lib.loadAsr(path)
    asr = { path, model }
    log(`model loaded in ${Date.now() - started} ms on ${model.backend}`)
  }

  async function loadVad(path: string | undefined): Promise<boolean> {
    if (!path) return false
    if (vad?.path === path) return true
    try {
      vad?.session.dispose()
      vad?.model.dispose()
      vad = undefined
      const model = await lib.loadVad(path)
      if (model.vadInfo.sampleRate !== SAMPLE_RATE || model.vadInfo.frameSamples !== 512) throw new Error('Unexpected Silero frames.')
      vad = { path, model, session: model.createVadSession({ nThreads: 1 }) }
      return true
    } catch (err) {
      log(`Silero unavailable, every frame counts as speech: ${errorMessage(err)}`)
      return false
    }
  }

  /** The model's language code for a dictation's (`fr-BE` → `fr`), or none when it does not list it. */
  function languageFor(language: string | undefined): string | undefined {
    const base = language?.split(/[-_]/)[0].toLowerCase()
    if (!base || !asr) return undefined
    const offered = asr.model.capabilities.languages
    return offered.includes(base) ? base : undefined
  }

  /**
   * One clip's text. Every clip given holds speech (Silero's, or every frame without it), so an empty answer is tried
   * again: Canary 180M Flash ends at once on some clips that open on speech in noise (8 of 21 dictations on a laptop's
   * microphone, live phrases and accurate pass alike) and hears the same clip with silence around it, or else with
   * punctuation and capitals off.
   */
  async function hear(d: Dictation, pcm: Float32Array, signal?: AbortSignal): Promise<string> {
    const session = asrSession()
    const { text } = await session.run(pcm, { language: d.language, signal })
    if (text.trim()) return text
    const again = (await session.run(withSilence(pcm), { language: d.language, signal })).text
    if (again.trim() || !asr?.model.supports('pnc')) return again
    return (await session.run(pcm, { language: d.language, signal, pnc: 'off' })).text
  }

  async function transcribe(d: Dictation, pcm: Float32Array, signal?: AbortSignal): Promise<string[]> {
    try {
      return [await hear(d, pcm, signal)]
    } catch (err) {
      dropSession()
      if (!tooLong(err) || pcm.length <= MIN_SPLIT) throw err
      const middle = Math.floor(pcm.length / 2)
      return [...(await transcribe(d, pcm.subarray(0, middle), signal)), ...(await transcribe(d, pcm.subarray(middle), signal))]
    }
  }

  function sendPartial(d: Dictation) {
    const text = joinTexts([...d.texts, d.tail])
    if (text === d.sent || current !== d) return
    d.sent = text
    post({ type: 'partial', session: d.session, text })
  }

  /** Starts the next live transcription, if the model is free: a closed phrase first, else a preview of the open one. */
  function pump(d: Dictation) {
    if (d.live || d.ended || current !== d) return
    const closed = closedPhrases(d.rec, d.from)
    if (closed.from !== d.from) {
      d.waiting.push(...closed.phrases)
      d.from = closed.from
      d.tail = ''
      d.previewed = d.from
    }
    let job: (() => Promise<void>) | undefined
    const phrase = d.waiting.shift()
    if (phrase) {
      const pcm = d.rec.slice(phrase.start, phrase.end)
      job = async () => {
        d.texts.push(...(await transcribe(d, pcm, d.abort.signal)))
      }
    } else if (d.rec.scored - d.previewed >= PREVIEW_EVERY && d.rec.hasSpeech(d.from, d.rec.scored)) {
      const from = d.from
      const to = d.rec.scored
      const pcm = d.rec.slice(from, to)
      d.previewed = to
      job = async () => {
        const texts = await transcribe(d, pcm, d.abort.signal)
        if (d.from === from) d.tail = joinTexts(texts)
      }
    }
    if (!job) return
    d.live = job()
      .then(() => sendPartial(d))
      .catch((err: unknown) => {
        if (!d.ended) log(`live transcription failed: ${errorMessage(err)}`)
      })
      .finally(() => {
        d.live = undefined
        pump(d)
      })
  }

  function audio(d: Dictation, pcm: Float32Array) {
    d.rec.append(pcm)
    d.vadQueue = d.vadQueue.then(async () => {
      if (d.ended) return
      if (d.useVad && vad) {
        try {
          const result = await vad.session.streamFeed(pcm)
          d.rec.score(result.firstFrame, result.probs)
        } catch (err) {
          log(`Silero failed, every frame counts as speech: ${errorMessage(err)}`)
          d.useVad = false
        }
      }
      if (!d.useVad) d.rec.scoreAll(false)
      pump(d)
    })
  }

  async function finish(d: Dictation): Promise<string> {
    await d.vadQueue
    d.ended = true
    // The accurate pass needs the model: the live one in flight stops.
    d.abort.abort()
    await d.live
    if (d.useVad && vad) {
      try {
        const tail = await vad.session.streamFlush()
        d.rec.score(tail.firstFrame, tail.probs)
      } catch (err) {
        log(`Silero failed on the last frames: ${errorMessage(err)}`)
      }
    }
    d.rec.scoreAll(true)
    dropSession()
    const texts: string[] = []
    const pieces = finalPieces(d.rec)
    for (const piece of pieces) {
      if (current !== d) return ''
      texts.push(...(await transcribe(d, d.rec.slice(piece.start, piece.end))))
    }
    const accurate = joinTexts(texts)
    if (accurate) return accurate
    // The accurate pass heard nothing where the live phrases heard words (`hear` tries each clip three ways): those
    // words, rather than "No speech heard". Logged, never the words.
    const live = joinTexts([...d.texts, d.tail])
    if (live) log(`the accurate pass was empty over ${pieces.length} piece(s), ${(d.rec.length / SAMPLE_RATE).toFixed(1)} s: the live text kept`)
    return live
  }

  function stop(d: Dictation | undefined) {
    if (!d) return
    d.ended = true
    d.abort.abort()
    if (current === d) current = undefined
    if (d.useVad && vad) vad.session.streamReset().catch(() => {})
  }

  const reply = (id: number, text?: string) => post({ type: 'reply', id, ok: true, text })

  return {
    async handle(message: ToHost): Promise<void> {
      switch (message.type) {
        case 'begin': {
          stop(current)
          try {
            await loadAsr(message.modelPath)
          } catch (err) {
            post({ type: 'reply', id: message.id, ok: false, kind: 'load', message: errorMessage(err) })
            return
          }
          const useVad = await loadVad(message.vadPath)
          if (useVad && vad) await vad.session.streamReset().catch(() => {})
          current = {
            session: message.session,
            language: languageFor(message.language),
            rec: new Recording(),
            useVad,
            from: 0,
            waiting: [],
            texts: [],
            tail: '',
            previewed: 0,
            sent: '',
            vadQueue: Promise.resolve(),
            abort: new AbortController(),
            ended: false
          }
          reply(message.id)
          return
        }
        case 'audio':
          if (current?.session === message.session && !current.ended) audio(current, message.pcm)
          return
        case 'finish': {
          const d = current
          if (!d || d.session !== message.session) {
            reply(message.id, '')
            return
          }
          try {
            const text = await finish(d)
            reply(message.id, current === d ? text : '')
          } catch (err) {
            post({ type: 'reply', id: message.id, ok: false, kind: 'engine', message: errorMessage(err) })
          } finally {
            if (current === d) current = undefined
          }
          return
        }
        case 'cancel':
          if (current?.session === message.session) stop(current)
          return
        case 'unload':
          stop(current)
          dropSession()
          asr?.model.dispose()
          vad?.session.dispose()
          vad?.model.dispose()
          asr = vad = undefined
          reply(message.id)
          return
      }
    }
  }
}
