import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { capturesClient, browsersClient } from './client'
import { sessionsClient } from '@/lib/clients'
import { FragmentedMp4 } from './mp4'
import { drawPointer, fitImage, pointerOnCanvas } from './pointer'
import type { RecordingPointer } from '../shared'

/**
 * H.264 in MP4 first: it plays in QuickTime, Finder previews and issue trackers. Chromium's MP4 MediaRecorder keeps
 * the whole video in memory until it stops, so the frames go through WebCodecs into our own fragmented MP4
 * (`mp4.ts`), which reaches disk every couple of seconds. WebM from MediaRecorder (it streams) is the fallback.
 */
const AVC = ['avc1.640033', 'avc1.4d0033']
const WEBM = ['video/webm;codecs=vp9', 'video/webm']
const BITRATE = 5_000_000
/** A key frame at least this often (µs): each one closes a fragment, which then goes to disk. */
const KEY_US = 2_000_000
/** A still page sends no frames: its picture is encoded again after this long (ms), so the video keeps reaching disk. */
const IDLE_MS = 1000

type Send = (data: Uint8Array | Blob) => void

interface Video {
  ext: 'mp4' | 'webm'
  /** The canvas changed. */
  frame(): void
  finish(): Promise<void>
  cancel(): void
}

const bytesOf = (d: AllowSharedBufferSource) =>
  ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice()

class Mp4Video implements Video {
  readonly ext = 'mp4'
  private encoder: VideoEncoder
  private mp4: FragmentedMp4 | null = null
  private start = performance.now()
  private last = -1
  private lastAt = 0
  private lastKey = -Infinity
  private broken = false
  private idle: ReturnType<typeof setInterval>

  constructor(private canvas: HTMLCanvasElement, codec: string, send: Send) {
    const { width, height } = canvas
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const description = meta?.decoderConfig?.description
        if (!this.mp4 && description) this.mp4 = new FragmentedMp4(send, { width, height, avcC: bytesOf(description) })
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        this.mp4?.add({ data, timestamp: chunk.timestamp, key: chunk.type === 'key' })
      },
      error: (err) => {
        // The video stops there; what reached disk stays.
        this.broken = true
        console.warn('Recording encoder:', err.message)
      }
    })
    this.encoder.configure({ codec, width, height, bitrate: BITRATE, framerate: 30, latencyMode: 'realtime', avc: { format: 'avc' } })
    this.idle = setInterval(() => {
      if (performance.now() - this.lastAt >= IDLE_MS) this.frame()
    }, IDLE_MS)
  }

  private now() {
    return Math.max(Math.round((performance.now() - this.start) * 1000), this.last + 1)
  }

  frame() {
    // A frame the encoder has no time for is dropped; the next one shows the page as it is then.
    if (this.broken || this.encoder.state !== 'configured' || this.encoder.encodeQueueSize > 2) return
    const timestamp = (this.last = this.now())
    this.lastAt = performance.now()
    const keyFrame = timestamp - this.lastKey >= KEY_US
    if (keyFrame) this.lastKey = timestamp
    const frame = new VideoFrame(this.canvas, { timestamp })
    try {
      this.encoder.encode(frame, { keyFrame })
    } finally {
      frame.close()
    }
  }

  async finish() {
    clearInterval(this.idle)
    const end = this.now()
    if (!this.broken) await this.encoder.flush().catch(() => {})
    this.mp4?.finish(end)
    this.cancel()
  }

  cancel() {
    clearInterval(this.idle)
    if (this.encoder.state !== 'closed') this.encoder.close()
  }
}

class WebmVideo implements Video {
  readonly ext = 'webm'
  private recorder: MediaRecorder

  constructor(canvas: HTMLCanvasElement, mimeType: string, send: Send) {
    this.recorder = new MediaRecorder(canvas.captureStream(30), { mimeType, videoBitsPerSecond: BITRATE })
    this.recorder.ondataavailable = (e) => {
      if (e.data.size) send(e.data)
    }
    this.recorder.start(1000)
  }

  frame() {
    // The canvas stream picks up each change itself.
  }

  async finish() {
    const { recorder } = this
    if (recorder.state === 'inactive') return
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve()
      recorder.stop()
    })
  }

  cancel() {
    this.recorder.ondataavailable = null
    if (this.recorder.state !== 'inactive') this.recorder.stop()
  }
}

/** The first way this computer can encode a `width` × `height` video, or null. */
async function openVideo(canvas: HTMLCanvasElement, send: Send): Promise<Video | null> {
  const { width, height } = canvas
  if (typeof VideoEncoder !== 'undefined') {
    for (const codec of AVC) {
      const config = { codec, width, height, bitrate: BITRATE, framerate: 30, latencyMode: 'realtime', avc: { format: 'avc' } } as const
      const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }))
      if (supported) return new Mp4Video(canvas, codec, send)
    }
  }
  const mime = WEBM.find((m) => MediaRecorder.isTypeSupported(m))
  return mime ? new WebmVideo(canvas, mime, send) : null
}

/**
 * Turns the browser's screencast frames (JPEGs from the main process) into a video: each frame is drawn on a canvas
 * with the mouse pointer over it (the screencast leaves it out; main sends its place), and the canvas is encoded as
 * either changes. The video's bytes go to main as they come (appended to the recording's folder), so
 * a long recording never sits whole in memory or in one IPC message.
 */
class Encoder {
  private canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')
  private video: Video | null = null
  /** Set while the video is being opened (the first frame's size decides it). */
  private opening: Promise<void> | null = null
  private ended = false
  /** The bytes sent so far, one after the other: main appends them in this order. */
  private sending: Promise<void> = Promise.resolve()
  private sent = false
  /** Only the newest frame waits while one is being drawn; older ones are dropped. */
  private next: Uint8Array | null = null
  /** The pointer moved since the canvas was last drawn. */
  private moved = false
  private drawing = false
  /** The last page picture and the pointer's place on it: the canvas is drawn from both. */
  private page: ImageBitmap | null = null
  private pointerAt: RecordingPointer = null
  /** Set once the main process confirmed the recording, so stale state events can't cancel it. */
  live = false

  constructor(private browserId: BrowserId) {}

  private send: Send = (data) => {
    this.sent = true
    this.sending = this.sending
      .then(async () => capturesClient.recordingChunk(this.browserId, data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data))
      .catch(() => {
        // Bytes main could not take (the recording ended meanwhile): the video stops there.
      })
  }

  frame(jpeg: Uint8Array) {
    this.next = jpeg
    if (!this.drawing) void this.drain()
  }

  pointer(at: RecordingPointer) {
    this.pointerAt = at
    this.moved = true
    if (!this.drawing) void this.drain()
  }

  private async drain() {
    this.drawing = true
    while (this.next || this.moved) {
      const jpeg = this.next
      this.next = null
      this.moved = false
      try {
        if (jpeg) await this.decode(jpeg)
        this.draw()
      } catch {
        // A corrupt frame is skipped; the previous one stays on screen.
      }
    }
    this.drawing = false
  }

  /** The frame becomes the page picture; the first one opens the video. */
  private async decode(jpeg: Uint8Array) {
    const bitmap = await createImageBitmap(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }))
    const { canvas } = this
    if (!this.opening) {
      // The first frame fixes the video size (H.264 needs even dimensions); later frames are letterboxed.
      canvas.width = bitmap.width - (bitmap.width % 2)
      canvas.height = bitmap.height - (bitmap.height % 2)
      this.opening = openVideo(canvas, this.send).then((video) => {
        if (this.ended) video?.cancel()
        else this.video = video
      })
    }
    await this.opening
    this.page?.close()
    this.page = bitmap
    if (this.ended) this.dropPage()
  }

  /** The page picture, then the pointer over it. */
  private draw() {
    const { ctx, canvas, page } = this
    if (!ctx || !page || this.ended) return
    const at = fitImage(canvas, page)
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(page, at.x, at.y, at.width, at.height)
    const tip = pointerOnCanvas(this.pointerAt, at)
    if (tip) drawPointer(ctx, tip)
    this.video?.frame()
  }

  private dropPage() {
    this.page?.close()
    this.page = null
  }

  /** Stops encoding once the last bytes are on disk: the video's format, or null when nothing was encoded. */
  async finish(): Promise<{ ext: string } | null> {
    this.next = null
    await this.opening
    this.ended = true
    this.dropPage()
    const { video } = this
    if (!video) return null
    await video.finish()
    await this.sending
    return this.sent ? { ext: video.ext } : null
  }

  cancel() {
    this.next = null
    this.ended = true
    this.dropPage()
    this.video?.cancel()
  }
}

/** Recordings in progress, by browser, with the session the browser belongs to. */
const encoders = new Map<BrowserId, { encoder: Encoder; sessionId: string }>()

capturesClient.on('frame', ({ browserId, jpeg }) => encoders.get(browserId)?.encoder.frame(jpeg))
capturesClient.on('pointer', ({ browserId, at }) => encoders.get(browserId)?.encoder.pointer(at))

// The main process ends recordings on its own when the page or session goes away.
sessionsClient.on('deleted', (e) => {
  for (const [browserId, { encoder, sessionId }] of encoders) {
    if (sessionId !== e.sessionId) continue
    encoder.cancel()
    encoders.delete(browserId)
  }
})
browsersClient.on('state', (e) => {
  const encoder = encoders.get(e.browserId)?.encoder
  if (!encoder) return
  if (e.state?.recording) {
    encoder.live = true
  } else if (encoder.live) {
    encoder.cancel()
    encoders.delete(e.browserId)
  }
})

/** Records the browser's page for `chatId` (the chat on screen), which gets the recording when it stops. */
export async function startRecording(sessionId: string, browserId: BrowserId, chatId: ChatId) {
  if (encoders.has(browserId)) return
  const encoder = new Encoder(browserId)
  encoders.set(browserId, { encoder, sessionId })
  try {
    await capturesClient.startRecording(browserId, chatId)
    encoder.live = true
  } catch (err) {
    encoder.cancel()
    encoders.delete(browserId)
    throw err
  }
}

/**
 * Stops the browser's recording; it becomes an attachment of the next message of `target` (null: none yet, for a
 * new chat), by default of the chat it was started for.
 */
export async function stopRecording(browserId: BrowserId, target?: ChatId | null) {
  const encoder = encoders.get(browserId)?.encoder
  encoders.delete(browserId)
  // Without an encoder (the window reloaded mid-recording) the steps and the chunks already on disk are kept.
  const video = (await encoder?.finish().catch(() => null)) ?? null
  return capturesClient.stopRecording(browserId, video, target)
}
