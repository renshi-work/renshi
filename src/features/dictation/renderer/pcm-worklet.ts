/**
 * The AudioWorklet that turns the microphone into what the engines take (`recorder.ts` loads it, bundled by Vite as a
 * worker: `?worker&url`): 16 kHz mono float32 in ~100 ms chunks, each posted with its level. `'flush'` posts what is
 * left, then `{ flushed: true }`.
 */
import { Downsampler, level } from './resample'

// The AudioWorkletGlobalScope's own names (not in TypeScript's DOM library).
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

class PcmProcessor extends AudioWorkletProcessor {
  private readonly downsampler = new Downsampler(sampleRate)

  constructor() {
    super()
    this.port.onmessage = (event: MessageEvent) => {
      if (event.data !== 'flush') return
      const rest = this.downsampler.flush()
      if (rest) this.post(rest)
      this.port.postMessage({ flushed: true })
    }
  }

  process(inputs: Float32Array[][]): boolean {
    const [channels] = inputs
    if (channels?.length) for (const chunk of this.downsampler.push(channels)) this.post(chunk)
    return true
  }

  private post(pcm: Float32Array) {
    this.port.postMessage({ pcm, level: level(pcm) }, [pcm.buffer])
  }
}

registerProcessor('renshi-pcm', PcmProcessor)
