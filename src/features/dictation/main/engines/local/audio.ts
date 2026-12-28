/**
 * A dictation's recording and Silero's speech probability for each of its 32 ms frames, and where to cut it: into
 * phrases at the pauses while it runs (the live text), into pieces of at most ~30 s at the best pauses at the end (the
 * accurate pass). Plain data, no transcribe-cpp: the host feeds it.
 */

export const SAMPLE_RATE = 16_000
/** Samples per Silero frame (32 ms at 16 kHz). */
export const FRAME = 512

/** A frame at or above this is speech. */
const SPEECH = 0.5
/** A frame below this is silence (between the two: as before, Silero's hysteresis). */
const SILENCE = 0.35
const seconds = (s: number) => Math.round(s * SAMPLE_RATE)
const framesOf = (s: number) => Math.round((s * SAMPLE_RATE) / FRAME)

/** A pause this long closes a live phrase. */
const PAUSE_FRAMES = framesOf(0.5)
/** A live phrase with no such pause is cut anyway, at its quietest point after half of this. */
const MAX_PHRASE = seconds(20)
/** The accurate pass's pieces: at most this long (the models' comfortable window), cut at the best pause after half. */
export const MAX_PIECE = seconds(30)
/** Kept around speech when trimming silence. */
const PAD = seconds(0.3)

export interface Span {
  start: number
  end: number
}

export class Recording {
  private pcm = new Float32Array(SAMPLE_RATE * 30)
  /** Samples recorded. */
  length = 0
  /** Silero's probability per frame, in order. */
  readonly probs: number[] = []

  append(chunk: Float32Array): void {
    if (this.length + chunk.length > this.pcm.length) {
      const bigger = new Float32Array(Math.max(this.pcm.length * 2, this.length + chunk.length))
      bigger.set(this.pcm.subarray(0, this.length))
      this.pcm = bigger
    }
    this.pcm.set(chunk, this.length)
    this.length += chunk.length
  }

  /** Silero's probabilities for frames `first`… (they must follow the ones scored). */
  score(first: number, probs: readonly number[]): void {
    if (first !== this.probs.length) throw new Error(`Silero frames out of order (${first} after ${this.probs.length}).`)
    for (const p of probs) this.probs.push(Number.isFinite(p) ? p : 0)
  }

  /** Every frame counts as speech: no Silero (its file missing or failing). */
  scoreAll(final: boolean): void {
    const frames = final ? Math.ceil(this.length / FRAME) : Math.floor(this.length / FRAME)
    while (this.probs.length < frames) this.probs.push(1)
  }

  /** The samples scored so far (whole frames, up to what was recorded). */
  get scored(): number {
    return Math.min(this.length, this.probs.length * FRAME)
  }

  /** A copy of samples [start, end): transcribe-cpp borrows its input, and this buffer grows. */
  slice(start: number, end: number): Float32Array {
    return this.pcm.slice(start, Math.min(end, this.length))
  }

  hasSpeech(start: number, end: number): boolean {
    for (let f = Math.floor(start / FRAME); f < Math.min(this.probs.length, Math.ceil(end / FRAME)); f++) {
      if (this.probs[f] >= SPEECH) return true
    }
    return false
  }

  /** Where to cut in [from, to): the middle of the longest silence, else the quietest frame; undefined with no frame. */
  bestCut(from: number, to: number): number | undefined {
    const first = Math.ceil(from / FRAME)
    const last = Math.min(this.probs.length, Math.floor(to / FRAME))
    if (first >= last) return undefined
    let best: Span | undefined
    let run: number | undefined
    let quietest = first
    for (let f = first; f <= last; f++) {
      const silent = f < last && this.probs[f] < SILENCE
      if (f < last && this.probs[f] <= this.probs[quietest]) quietest = f
      if (silent) run ??= f
      else if (run !== undefined) {
        // Ties go to the later silence: longer pieces, fewer cuts.
        if (!best || f - run >= best.end - best.start) best = { start: run, end: f }
        run = undefined
      }
    }
    return best ? Math.floor((best.start + best.end) / 2) * FRAME : quietest * FRAME
  }
}

/**
 * The phrases closed since `from` (a sample, where the open phrase starts): each ends at a pause of half a second, or
 * at the quietest point once it runs past 20 s. Phrases with no speech are skipped. Returns them and the new `from`.
 */
export function closedPhrases(rec: Recording, from: number): { phrases: Span[]; from: number } {
  const phrases: Span[] = []
  const frames = rec.probs
  let start = from
  let spoke = false
  let silentSince: number | undefined
  for (let f = Math.floor(start / FRAME); f < frames.length; f++) {
    const p = frames[f]
    if (p >= SPEECH) {
      spoke = true
      silentSince = undefined
    } else if (p < SILENCE) silentSince ??= f
    if (spoke && silentSince !== undefined && f + 1 - silentSince >= PAUSE_FRAMES) {
      // Cut in the pause, a little after the speech ended.
      const cut = Math.min((silentSince + Math.ceil(PAUSE_FRAMES / 2)) * FRAME, rec.scored)
      phrases.push({ start, end: cut })
      start = cut
      spoke = false
      silentSince = undefined
      f = Math.floor(cut / FRAME) - 1
    } else if ((f + 1) * FRAME - start > MAX_PHRASE) {
      const cut = rec.bestCut(start + MAX_PHRASE / 2, start + MAX_PHRASE) ?? start + MAX_PHRASE
      if (rec.hasSpeech(start, cut)) phrases.push({ start, end: cut })
      start = cut
      spoke = false
      silentSince = undefined
      f = Math.floor(cut / FRAME) - 1
    }
  }
  // Silence before any speech: the open phrase starts near its end.
  if (!spoke && rec.scored - start > PAD) start = rec.scored - PAD
  return { phrases, from: start }
}

/**
 * The accurate pass's pieces over the whole recording: the silence before the first and after the last speech trimmed,
 * then cut at the best pause into pieces of at most 30 s. Empty when nothing was heard.
 */
export function finalPieces(rec: Recording, max = MAX_PIECE): Span[] {
  const frames = rec.probs
  const first = frames.findIndex((p) => p >= SPEECH)
  if (first < 0) return []
  let last = frames.length - 1
  while (frames[last] < SPEECH) last--
  const end = Math.min(rec.length, (last + 1) * FRAME + PAD)
  let start = Math.max(0, first * FRAME - PAD)
  const pieces: Span[] = []
  while (end - start > max) {
    const cut = rec.bestCut(start + max / 2, start + max) ?? start + max
    pieces.push({ start, end: cut })
    start = cut
  }
  pieces.push({ start, end })
  return pieces.filter((piece) => rec.hasSpeech(piece.start, piece.end))
}

/** Texts joined into one: single spaces, trimmed. */
export const joinTexts = (texts: readonly string[]) => texts.map((t) => t.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ')
