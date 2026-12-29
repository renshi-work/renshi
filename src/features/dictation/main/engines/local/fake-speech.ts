import { FRAME, SAMPLE_RATE } from './audio'
import type { AsrModel, SpeechLib, VadModel } from './host'

/**
 * A stand-in for transcribe-cpp in tests. Audio is written as words: a word is a run of samples holding its number
 * (`speak`), silence is 0. The "model" answers the words it hears ("w1 w2"); "Silero" scores a frame 0.9 when it holds
 * a word, 0.05 when silent.
 */
export interface FakeSpeech extends SpeechLib {
  runs: { seconds: number; language?: string; pnc?: 'off' }[]
  loads: string[]
  /** Makes the next ASR runs fail. */
  failRuns: boolean
  /** Makes the next ASR runs hear nothing (''). */
  blankRuns: boolean
  /** When set, a run hears nothing unless this says it does: Canary 180M Flash's empty answers on some clips. */
  hears?: (pcm: Float32Array, opts: { pnc?: 'off' } | undefined) => boolean
  /** The model turns punctuation and capitals off on request (`supports('pnc')`). Default true. */
  pnc: boolean
  disposed: string[]
}

/** PCM for a script: a positive number is a word of 0.4 s, a negative one a silence of that many seconds. */
export function speak(...script: number[]): Float32Array {
  const parts = script.map((n) => (n > 0 ? new Float32Array(0.4 * SAMPLE_RATE).fill(n) : new Float32Array(Math.round(-n * SAMPLE_RATE))))
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export function fakeSpeech(): FakeSpeech {
  const fake: FakeSpeech = {
    runs: [],
    loads: [],
    failRuns: false,
    blankRuns: false,
    pnc: true,
    disposed: [],
    async loadAsr(path) {
      fake.loads.push(path)
      if (path.includes('broken')) throw new Error('not a GGUF file')
      const model: AsrModel = {
        backend: 'FAKE',
        capabilities: { languages: ['en', 'fr'] },
        supports: (feature) => feature === 'pnc' && fake.pnc,
        createSession: () => ({
          async run(pcm, opts) {
            await new Promise((r) => setTimeout(r, 1))
            opts?.signal?.throwIfAborted()
            if (fake.failRuns) throw new Error('compute failed')
            fake.runs.push({ seconds: pcm.length / SAMPLE_RATE, language: opts?.language, pnc: opts?.pnc })
            if (fake.blankRuns || (fake.hears && !fake.hears(pcm, opts))) return { text: '' }
            const words: number[] = []
            for (let i = 0; i < pcm.length; i++) {
              const v = pcm[i]
              if (v > 0 && words.at(-1) !== v) words.push(v)
              else if (v === 0 && words.at(-1) !== 0 && words.length) words.push(0)
            }
            return { text: words.filter((w) => w > 0).map((w) => `w${w}`).join(' ') }
          },
          dispose: () => {}
        }),
        dispose: () => fake.disposed.push(path)
      }
      return model
    },
    async loadVad(path) {
      fake.loads.push(path)
      let pending = new Float32Array(0)
      let frame = 0
      const score = (pcm: Float32Array) => {
        const probs: number[] = []
        for (let at = 0; at + FRAME <= pcm.length; at += FRAME) probs.push(pcm.subarray(at, at + FRAME).some((v) => v > 0) ? 0.9 : 0.05)
        return probs
      }
      const model: VadModel = {
        vadInfo: { sampleRate: SAMPLE_RATE, frameSamples: FRAME },
        createVadSession: () => ({
          async streamFeed(pcm) {
            const all = new Float32Array(pending.length + pcm.length)
            all.set(pending)
            all.set(pcm, pending.length)
            const whole = Math.floor(all.length / FRAME) * FRAME
            pending = all.slice(whole)
            const probs = score(all.subarray(0, whole))
            const first = frame
            frame += probs.length
            return { firstFrame: first, probs }
          },
          async streamFlush() {
            const padded = new Float32Array(pending.length ? FRAME : 0)
            padded.set(pending)
            const probs = score(padded)
            const first = frame
            pending = new Float32Array(0)
            frame = 0
            return { firstFrame: first, probs }
          },
          async streamReset() {
            pending = new Float32Array(0)
            frame = 0
          },
          dispose: () => {}
        }),
        dispose: () => fake.disposed.push(path)
      }
      return model
    }
  }
  return fake
}
