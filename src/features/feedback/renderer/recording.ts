import type { FeedbackRecording } from '../shared'

/** A recording stops by itself after this long. */
export const MAX_RECORDING_MS = 120_000

/** H.264 in MP4 first (it plays in QuickTime and in the browser Sentry is read in), else WebM. */
const TYPES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
const BITRATE = 2_500_000

/** A recording of the draft: what is sent, and what the form plays. */
export interface Clip extends FeedbackRecording {
  /** A blob: URL of `data` (revoked when the clip goes). */
  url: string
  /** How long it lasts, in ms. */
  ms: number
}

/** The window's picture refused: on macOS, the Screen Recording leave missing; elsewhere the system said no. */
export class RecordingRefused extends Error {}

/**
 * Renshi's window as it moves, no sound: main grants the window itself to the next `getDisplayMedia` (after
 * `prepareRecording`), so no picker shows. Held in memory until Stop (two minutes are ~40 MB).
 */
export class WindowRecording {
  private chunks: Blob[] = []
  private readonly started = performance.now()
  private stopped: Promise<void>

  private constructor(
    private readonly stream: MediaStream,
    private readonly recorder: MediaRecorder,
    onEnd: () => void
  ) {
    this.stopped = new Promise((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }))
    recorder.addEventListener('dataavailable', (e) => e.data.size && this.chunks.push(e.data))
    // The window's picture ended by itself (the window closed, the OS took the leave back).
    stream.getVideoTracks()[0]?.addEventListener('ended', onEnd, { once: true })
    recorder.start(1000)
  }

  static async start(onEnd: () => void): Promise<WindowRecording> {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
    if (!type) throw new Error('This system cannot record video.')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 30 }, width: { max: 1920 }, height: { max: 1200 } }, audio: false })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') throw new RecordingRefused('The system did not let Renshi record its window.')
      throw err
    }
    return new WindowRecording(stream, new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: BITRATE }), onEnd)
  }

  /** Stops and gives the clip; null when nothing was recorded. */
  async stop(): Promise<Clip | null> {
    const ms = performance.now() - this.started
    if (this.recorder.state !== 'inactive') this.recorder.stop()
    await this.stopped
    this.release()
    if (!this.chunks.length) return null
    const type = this.recorder.mimeType.startsWith('video/webm') ? 'video/webm' : 'video/mp4'
    const blob = new Blob(this.chunks, { type })
    this.chunks = []
    return { data: new Uint8Array(await blob.arrayBuffer()), type, url: URL.createObjectURL(blob), ms }
  }

  /** Stops and keeps nothing. */
  cancel() {
    if (this.recorder.state !== 'inactive') this.recorder.stop()
    this.chunks = []
    this.release()
  }

  private release() {
    for (const track of this.stream.getTracks()) track.stop()
  }
}

/** "0:42", "1:05". */
export function clipTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
