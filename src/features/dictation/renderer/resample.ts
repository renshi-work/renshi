/** What the engines take: 16 kHz mono float32 PCM. */
export const SPEECH_RATE = 16000
/** One `audio` call: ~100 ms. */
export const CHUNK_SAMPLES = 1600

/**
 * The microphone's frames (any rate, any number of channels) as 16 kHz mono chunks of `chunk` samples: the channels
 * averaged, then each output sample the mean of the input samples it spans (a box filter, enough against aliasing for
 * speech). Runs in the AudioWorklet (`pcm-worklet.ts`), plain code so it is tested in Node.
 */
export class Downsampler {
  private readonly ratio: number
  private acc = 0
  private count = 0
  private last = 0
  /** Input samples read so far, and where the next output sample ends, in input samples. */
  private read = 0
  private next: number
  private out: Float32Array
  private filled = 0

  constructor(inputRate: number, outputRate = SPEECH_RATE, chunk = CHUNK_SAMPLES) {
    this.ratio = inputRate / outputRate
    this.next = this.ratio
    this.out = new Float32Array(chunk)
  }

  /** One frame of the input's channels (each the same length); returns the chunks it completed. */
  push(channels: readonly Float32Array[]): Float32Array[] {
    const done: Float32Array[] = []
    const n = channels.length
    if (!n) return done
    const length = channels[0].length
    for (let i = 0; i < length; i++) {
      let x = 0
      for (let c = 0; c < n; c++) x += channels[c][i]
      x /= n
      this.acc += x
      this.count++
      this.read++
      this.last = x
      // Several outputs per input sample when the input is slower than 16 kHz.
      while (this.read >= this.next) {
        this.emit(this.count ? this.acc / this.count : this.last, done)
        this.acc = 0
        this.count = 0
        this.next += this.ratio
      }
    }
    return done
  }

  /** What is left, as a shorter chunk; null when nothing is. */
  flush(): Float32Array | null {
    if (this.count) {
      this.emit(this.acc / this.count, [])
      this.acc = 0
      this.count = 0
    }
    if (!this.filled) return null
    const rest = this.out.slice(0, this.filled)
    this.filled = 0
    return rest
  }

  private emit(sample: number, done: Float32Array[]) {
    this.out[this.filled++] = sample
    if (this.filled === this.out.length) {
      done.push(this.out)
      this.out = new Float32Array(this.out.length)
      this.filled = 0
    }
  }
}

/** A chunk's loudness for the level bars, 0–1 (speech is about 0.3–0.9). */
export function level(pcm: Float32Array): number {
  if (!pcm.length) return 0
  let sum = 0
  for (const x of pcm) sum += x * x
  return Math.min(1, Math.sqrt(Math.sqrt(sum / pcm.length)) * 1.6)
}
