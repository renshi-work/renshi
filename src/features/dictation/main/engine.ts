import type { AppleSpeechStatus, ModelStatus, SpeechModelId } from '../shared'

/**
 * One dictation on an engine: audio goes in as recorded, tentative text comes out as it goes (`onPartial`), the
 * accurate text at `finish`. Implemented by the local engine (transcribe-cpp, engines/local/) and Apple Speech
 * (engines/apple/); the orchestrator (dictation.ts) only knows this.
 */
export interface EngineSession {
  /** 16 kHz mono float32 PCM, in order. */
  feed(pcm: Float32Array): void
  /** The accurate pass over the whole recording; '' when nothing was heard. Rejects with `dictationError(code)`. */
  finish(): Promise<string>
  /** Stops at once; nothing is transcribed. */
  cancel(): void
}

export interface EngineStartOptions {
  /** A language code (`fr`, `fr-BE`), or undefined: detect (models that detect) / the system locale (Apple Speech). */
  language?: string
  /** The tentative text so far, whole: Apple's partial results; a downloaded model's phrases, each cut at a pause. */
  onPartial(text: string): void
}

/** The local engine: transcribe-cpp in a utility process, on a downloaded model. */
export interface LocalEngine {
  /** Loads the model (and VAD) if needed and starts a session. Rejects `model-missing` / `model-damaged` / `engine-failed`. */
  start(model: SpeechModelId, options: EngineStartOptions): Promise<EngineSession>
  /** Unloads the model and stops the utility process (idle, quit). */
  dispose(): void
}

/** The downloaded models on disk (the data folder's `speech/models/`). */
export interface ModelStore {
  status(): Record<SpeechModelId, ModelStatus>
  /** Starts or resumes a download (the model, plus Silero VAD the first time); verifies size and SHA-256. */
  download(model: SpeechModelId): Promise<void>
  cancel(model: SpeechModelId): void
  remove(model: SpeechModelId): Promise<void>
  /** The verified file's path; undefined when not ready. */
  path(model: SpeechModelId): string | undefined
  vadPath(): string | undefined
  /** Called on every status change (progress included, throttled). */
  onChange(listener: () => void): () => void
}

/** Apple Speech (macOS 26+), through the Swift helper. */
export interface AppleEngine {
  status(): AppleSpeechStatus
  /** Reads availability and locales (once at startup, then on demand). */
  refresh(): Promise<void>
  /** Starts a session in `locale`; fetches the speech pack first if needed (status().pack shows its progress). Rejects `pack-failed` / `language` / `engine-failed`. */
  start(options: EngineStartOptions): Promise<EngineSession>
  onChange(listener: () => void): () => void
  dispose(): void
}
