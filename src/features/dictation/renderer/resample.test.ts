import { describe, expect, it } from 'vitest'
import { CHUNK_SAMPLES, Downsampler, level } from './resample'

const frame = (length: number, value: (i: number) => number) => Float32Array.from({ length }, (_, i) => value(i))

describe('Downsampler', () => {
  it('turns 48 kHz into 100 ms chunks at 16 kHz', () => {
    const d = new Downsampler(48000)
    const chunks: Float32Array[] = []
    // A second of 128-sample frames, as an AudioWorklet gets them.
    for (let i = 0; i < 48000 / 128; i++) chunks.push(...d.push([frame(128, () => 0.5)]))
    expect(chunks).toHaveLength(10)
    expect(chunks.every((c) => c.length === CHUNK_SAMPLES)).toBe(true)
    expect(chunks[3][17]).toBeCloseTo(0.5)
    expect(d.flush()).toBeNull()
  })

  it('averages the channels', () => {
    const d = new Downsampler(16000, 16000, 4)
    const [chunk] = d.push([frame(4, () => 1), frame(4, () => 0)])
    expect(Array.from(chunk)).toEqual([0.5, 0.5, 0.5, 0.5])
  })

  it('takes rates that are not a multiple of 16 kHz, and gives the rest on flush', () => {
    const d = new Downsampler(44100)
    let out = 0
    for (let i = 0; i < 441; i++) out += d.push([frame(100, (j) => (j % 2 ? 1 : -1))]).reduce((n, c) => n + c.length, 0)
    out += d.flush()?.length ?? 0
    // One second in, one second out (give or take the last sample).
    expect(Math.abs(out - 16000)).toBeLessThanOrEqual(1)
  })

  it('upsamples a slow microphone', () => {
    const d = new Downsampler(8000, 16000, 4)
    const [chunk] = d.push([frame(2, (i) => i + 1)])
    expect(Array.from(chunk)).toEqual([1, 1, 2, 2])
  })
})

describe('level', () => {
  it('is 0 for silence and grows with loudness, up to 1', () => {
    expect(level(new Float32Array(160))).toBe(0)
    expect(level(frame(160, () => 0.01))).toBeLessThan(level(frame(160, () => 0.1)))
    expect(level(frame(160, () => 1))).toBe(1)
  })
})
