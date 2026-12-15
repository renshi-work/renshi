import { describe, expect, it } from 'vitest'
import type { Screenshot, ScreenshotMarks } from '../shared'
import { screenshotPrompt } from './agent-text'

const shot = (marks: ScreenshotMarks): Screenshot => ({
  kind: 'screenshot',
  id: 's1',
  dir: '/tmp/shot',
  createdAt: 0,
  scope: 'image',
  rect: { x: 0, y: 0, width: 100, height: 50 },
  marks,
  image: 'screenshot.png',
  size: { width: 100, height: 50 }
})

describe('what the agent reads about a screenshot', () => {
  it('counts the freehand drawings with the other marks', () => {
    const text = screenshotPrompt(shot({ boxes: 1, arrows: 0, blurs: 0, pens: 2 }))
    expect(text).toContain('marked it up (1 box, 2 freehand drawings)')
    expect(text).toContain("drawings, numbers, highlights and notes on it are the user's")
  })

  it('reads a screenshot saved before the pen as before (no drawings)', () => {
    const text = screenshotPrompt(shot({ boxes: 0, arrows: 1, blurs: 0 }))
    expect(text).toContain('marked it up (1 arrow)')
    expect(text).not.toContain('freehand')
  })

  it('says nothing of marks when there are none', () => {
    expect(screenshotPrompt(shot({ boxes: 0, arrows: 0, blurs: 0, pens: 0 }))).not.toContain('marked it up')
  })
})
