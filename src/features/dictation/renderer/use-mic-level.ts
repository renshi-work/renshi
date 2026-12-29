import { useEffect, useState } from 'react'
import { ignore } from '@/lib/report'

/** Quieter than this reads as nothing, louder than `LOUD` as full (dBFS). */
const QUIET = -60
const LOUD = -10

/** How loud a stretch of samples is, 0 to 1 on a decibel scale. */
export function levelOf(samples: Float32Array): number {
  let sum = 0
  for (const s of samples) sum += s * s
  const rms = Math.sqrt(sum / Math.max(1, samples.length))
  if (rms <= 0) return 0
  const db = 20 * Math.log10(rms)
  return Math.min(1, Math.max(0, (db - QUIET) / (LOUD - QUIET)))
}

/**
 * The live level of a microphone (`default`, or a device id) while the caller shows it; `null` listens to nothing. The
 * stream and its audio graph stop when the device changes or the caller goes. `live` once the microphone is heard.
 */
export function useMicLevel(deviceId: string | null): { level: number; live: boolean } {
  const [level, setLevel] = useState(0)
  const [live, setLive] = useState(false)
  useEffect(() => {
    if (deviceId === null) return
    let stopped = false
    let stream: MediaStream | undefined
    let context: AudioContext | undefined
    let frame = 0
    const audio = deviceId === 'default' ? true : { deviceId: { exact: deviceId } }
    navigator.mediaDevices
      .getUserMedia({ audio })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop())
        stream = s
        context = new AudioContext()
        const analyser = context.createAnalyser()
        analyser.fftSize = 1024
        context.createMediaStreamSource(s).connect(analyser)
        const samples = new Float32Array(analyser.fftSize)
        let last = 0
        const tick = (time: number) => {
          // About 20 times a second is enough for a meter, and spares React.
          if (time - last > 50) {
            analyser.getFloatTimeDomainData(samples)
            setLevel(levelOf(samples))
            last = time
          }
          frame = requestAnimationFrame(tick)
        }
        frame = requestAnimationFrame(tick)
        setLive(true)
      })
      .catch(() => setLive(false))
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((t) => t.stop())
      context?.close().catch(ignore)
      setLevel(0)
      setLive(false)
    }
  }, [deviceId])
  return { level, live }
}
