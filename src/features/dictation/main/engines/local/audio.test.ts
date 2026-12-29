import { describe, expect, it } from 'vitest'
import { FRAME, Recording, SAMPLE_RATE, closedPhrases, finalPieces, joinTexts } from './audio'

/** A recording from a script: [seconds, speech?] runs, Silero's probabilities set to match. */
function recording(script: [number, boolean][]): Recording {
  const rec = new Recording()
  for (const [seconds, speech] of script) {
    const frames = Math.round((seconds * SAMPLE_RATE) / FRAME)
    rec.append(new Float32Array(frames * FRAME).fill(speech ? 0.5 : 0))
    rec.score(rec.probs.length, new Array(frames).fill(speech ? 0.9 : 0.05))
  }
  return rec
}

const secs = (samples: number) => Math.round((samples / SAMPLE_RATE) * 10) / 10

describe('closedPhrases', () => {
  it('closes a phrase at a half-second pause and keeps the open one', () => {
    const rec = recording([[0.3, false], [1.5, true], [0.8, false], [1, true]])
    const { phrases, from } = closedPhrases(rec, 0)
    expect(phrases).toHaveLength(1)
    expect(secs(phrases[0].start)).toBe(0)
    // Cut in the pause, a quarter second after the speech.
    expect(secs(phrases[0].end)).toBe(2)
    expect(from).toBe(phrases[0].end)
    // Nothing new: nothing closes again.
    expect(closedPhrases(rec, from).phrases).toEqual([])
  })

  it('does not close on a short breath', () => {
    const rec = recording([[1, true], [0.3, false], [1, true]])
    expect(closedPhrases(rec, 0).phrases).toEqual([])
  })

  it('moves past leading silence without a phrase', () => {
    const rec = recording([[3, false]])
    const { phrases, from } = closedPhrases(rec, 0)
    expect(phrases).toEqual([])
    expect(secs(from)).toBeCloseTo(2.7, 1)
  })

  it('cuts a phrase running past 20 s at its quietest point', () => {
    const rec = recording([[14, true], [0.2, false], [8, true]])
    const { phrases } = closedPhrases(rec, 0)
    expect(phrases).toHaveLength(1)
    expect(secs(phrases[0].end)).toBeCloseTo(14.1, 1)
  })
})

describe('finalPieces', () => {
  it('is empty when nothing was heard', () => {
    expect(finalPieces(recording([[5, false]]))).toEqual([])
  })

  it('trims the silence around the speech', () => {
    const [piece, ...rest] = finalPieces(recording([[2, false], [3, true], [2, false]]))
    expect(rest).toEqual([])
    expect(secs(piece.start)).toBeCloseTo(1.7, 1)
    expect(secs(piece.end)).toBeCloseTo(5.3, 1)
  })

  it('cuts long audio at the best pauses into pieces of at most 30 s', () => {
    const rec = recording([[20, true], [0.4, false], [5, true], [1, false], [20, true], [0.3, false], [25, true]])
    const pieces = finalPieces(rec)
    for (const p of pieces) expect(p.end - p.start).toBeLessThanOrEqual(30 * SAMPLE_RATE)
    // The longer pause wins over the earlier one: cut in the 1 s silence (25.4–26.4 s), then in the 0.3 s one.
    expect(secs(pieces[0].end)).toBeCloseTo(25.9, 1)
    expect(secs(pieces[1].end)).toBeCloseTo(46.5, 1)
    expect(pieces).toHaveLength(3)
    expect(pieces[2].end).toBe(rec.length)
  })

  it('without Silero (every frame speech) cuts every 30 s', () => {
    const rec = new Recording()
    rec.append(new Float32Array(65 * SAMPLE_RATE))
    rec.scoreAll(true)
    // At frame boundaries: 29.98 s, 29.98 s, the rest.
    expect(finalPieces(rec).map((p) => Math.round((p.end - p.start) / SAMPLE_RATE))).toEqual([30, 30, 5])
  })
})

it('joinTexts keeps single spaces', () => {
  expect(joinTexts([' Hello, ', '', 'world.  Again '])).toBe('Hello, world. Again')
})
