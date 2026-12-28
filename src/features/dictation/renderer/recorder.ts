import workletUrl from './pcm-worklet?worker&url'
import { ignore } from '@/lib/report'
import { recordingFailure } from './popovers'

/** A microphone being recorded (`openRecording`). */
export interface Recording {
  /** The device's name ("AirPods Pro"), for "… stopped mid-way". */
  label: string
  /** Posts what is left, then lets the microphone go. */
  stop(): Promise<void>
}

export interface RecordingOptions {
  /** Settings → Voice's microphone; unset, or unplugged: the system's default. */
  deviceId?: string
  /** ~100 ms of 16 kHz mono float32, in order, with its level (0–1). */
  onChunk(pcm: Float32Array, level: number): void
  /** The device went away mid-way (unplugged, AirPods back in their case). */
  onLost(): void
}

const constraints = (deviceId?: string): MediaStreamConstraints => ({
  audio: { ...(deviceId && { deviceId: { exact: deviceId } }), channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
})

async function microphone(deviceId?: string): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(constraints(deviceId))
  } catch (err) {
    // The one picked is not plugged in: the default one.
    if (deviceId && recordingFailure(err) === 'no-mic') return navigator.mediaDevices.getUserMedia(constraints())
    throw err
  }
}

/**
 * Records the microphone: `getUserMedia`, then an AudioWorklet (`pcm-worklet.ts`) that downmixes and resamples to
 * 16 kHz mono and posts ~100 ms chunks. Everything is let go on `stop` (the tracks, the audio context). Rejects with
 * `getUserMedia`'s error (`recordingFailure`).
 */
export async function openRecording({ deviceId, onChunk, onLost }: RecordingOptions): Promise<Recording> {
  const stream = await microphone(deviceId)
  const [track] = stream.getAudioTracks()
  const context = new AudioContext()
  let closed = false
  const release = () => {
    if (closed) return
    closed = true
    track?.removeEventListener('ended', lost)
    navigator.mediaDevices.removeEventListener('devicechange', check)
    for (const t of stream.getTracks()) t.stop()
    context.close().catch(ignore)
  }
  const lost = () => {
    if (!closed) onLost()
  }
  // Some systems end the track when the device goes; others only change the device list.
  const check = () => {
    if (track?.readyState === 'ended') return lost()
    const id = track?.getSettings().deviceId
    if (!id) return
    void navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => !devices.some((d) => d.kind === 'audioinput' && d.deviceId === id) && lost())
      .catch(ignore)
  }
  try {
    await context.audioWorklet.addModule(workletUrl)
    const source = context.createMediaStreamSource(stream)
    const node = new AudioWorkletNode(context, 'renshi-pcm', { numberOfOutputs: 1 })
    let flushed: (() => void) | null = null
    node.port.onmessage = (event: MessageEvent<{ pcm?: Float32Array; level?: number; flushed?: true }>) => {
      if (event.data.flushed) return flushed?.()
      if (event.data.pcm && !closed) onChunk(event.data.pcm, event.data.level ?? 0)
    }
    source.connect(node)
    // Pulled by the graph only when connected to its end; the processor writes silence.
    node.connect(context.destination)
    track?.addEventListener('ended', lost)
    navigator.mediaDevices.addEventListener('devicechange', check)
    return {
      label: track?.label ?? '',
      stop: async () => {
        if (closed) return
        await Promise.race([new Promise<void>((resolve) => ((flushed = resolve), node.port.postMessage('flush'))), new Promise((resolve) => setTimeout(resolve, 300))])
        source.disconnect()
        node.disconnect()
        release()
      }
    }
  } catch (err) {
    release()
    throw err
  }
}
