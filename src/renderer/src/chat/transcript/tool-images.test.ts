import { describe, expect, it } from 'vitest'
import type { ToolImage } from '../../../../shared/core/agents'
import type { TranscriptItem } from '../../../../shared/core/transcript'
import { lostReason, rowImages, thumbnailSize, thumbnails, turnImages, turnPages, type CallImage } from './tool-images'
import { groupTurns, turnFolds, type ToolItem } from './transcript'

/** Which images a turn shows above its answer, how a row of thumbnails cuts them, and the size of each before it loads. */

const kept = (file: string, width = 1280, height = 800): ToolImage => ({ file, width, height })
const LOST: ToolImage = { lost: 'too-large', bytes: 38 * 1024 * 1024 }
const call = (id: string, name: string, images?: ToolImage[], extra: Partial<ToolItem> = {}): ToolItem => ({ id, kind: 'tool', name, input: {}, status: 'done', ts: 1, ...(images && { images }), ...extra })
const user: TranscriptItem = { id: 'u', kind: 'user', text: 'Show me', ts: 0 }
const answer: TranscriptItem = { id: 'a', kind: 'assistant', text: 'Here.', ts: 2 }
const end: TranscriptItem = { id: 'e', kind: 'turn-end', ts: 3 }
const turnOf = (items: TranscriptItem[], running = false) => groupTurns([user, ...items], running)[0]

describe('turnImages', () => {
  it('gives each MCP tool one row, its calls’ images in order', () => {
    const turn = turnOf([
      call('t1', 'mcp__shots__take', [kept('a')], { input: { query: 'home' } }),
      call('t2', 'Bash'),
      call('t3', 'mcp__charts__draw', [kept('b')]),
      call('t4', 'mcp__shots__take', [LOST, kept('c')]),
      answer,
      end
    ])
    expect(turnImages(turn).map(({ name, images }) => [name, images.map((i) => i.id)])).toEqual([
      ['mcp__shots__take', ['t1:0', 't4:0', 't4:1']],
      ['mcp__charts__draw', ['t3:0']]
    ])
  })

  it('leaves out Renshi’s own tools, a file read and a subagent’s calls; the first and last are in their rows', () => {
    const own = call('t1', 'browser_take_screenshot', [kept('a')])
    const read = call('t2', 'Read', [kept('b')])
    const sub = call('t3', 'mcp__shots__take', [kept('c')], { parent: 'task' })
    const shown = call('t4', 'mcp__shots__take', [kept('d')])
    expect(turnImages(turnOf([own, read, call('task', 'Agent'), sub, answer, end]))).toEqual([])
    expect([own, read, sub, shown].map((tool) => rowImages(tool).length)).toEqual([1, 0, 1, 0])
  })

  it('is the same live and finished, while the fold closes over the work', () => {
    const items = [call('t1', 'mcp__shots__take', [kept('a')]), call('t2', 'Bash'), answer]
    const live = turnOf(items, true)
    const done = turnOf([...items, end])
    expect(turnFolds(live) && turnFolds(done)).toBe(true)
    expect(turnImages(live)).toEqual(turnImages(done))
  })

  it('shows nothing new for a chat saved before images were kept', () => {
    expect(turnImages(turnOf([call('t1', 'mcp__shots__take', undefined, { output: '[image]' }), answer, end]))).toEqual([])
  })
})

describe('thumbnails', () => {
  const row = (...images: ToolImage[]): CallImage[] => images.map((image, i) => ({ id: `${i}`, image, asked: '' }))
  const many = (n: number) => row(...Array.from({ length: n }, (_, i) => kept(`${i}`)))

  it('shows four at most, then how many more, which open the large view at the fifth', () => {
    expect(thumbnails(many(4))).toMatchObject({ more: 0 })
    expect(thumbnails(many(4)).shown.map((i) => i.at)).toEqual([0, 1, 2, 3])
    expect(thumbnails(many(5))).toMatchObject({ more: 1, moreAt: 4 })
    const { shown, more, moreAt, kept: all } = thumbnails(many(12))
    expect([shown.length, more, moreAt, all.length]).toEqual([4, 8, 4, 12])
  })

  it('counts an image that was not kept, but steps over it in the large view', () => {
    const t = thumbnails(row(kept('a'), LOST, kept('b'), kept('c'), LOST, kept('d')))
    expect(t.shown.map((i) => i.at)).toEqual([0, undefined, 1, 2])
    expect([t.more, t.moreAt, t.kept.length]).toEqual([2, 3, 4])
    expect(thumbnails(row(kept('a'), LOST, LOST, LOST, LOST))).toMatchObject({ more: 1, kept: [{ id: '0' }] })
    expect(thumbnails(row(kept('a'), LOST, LOST, LOST, LOST))).not.toHaveProperty('moreAt')
  })
})

describe('thumbnailSize', () => {
  it('is 104 px high in a row, as wide as its shape', () => {
    expect(thumbnailSize(kept('a', 1280, 800), false)).toEqual({ width: 166, height: 104 })
  })

  it('is up to 200 px high alone, never larger than the image', () => {
    expect(thumbnailSize(kept('a', 1280, 800), true)).toEqual({ width: 320, height: 200 })
    expect(thumbnailSize(kept('a', 150, 120), true)).toEqual({ width: 150, height: 120 })
    expect(thumbnailSize(kept('a', 16, 16), true)).toEqual({ width: 40, height: 40 })
  })

  it('cuts a very tall or very wide one', () => {
    expect(thumbnailSize(kept('a', 400, 4000), false)).toEqual({ width: 64, height: 104 })
    expect(thumbnailSize(kept('a', 4000, 400), false)).toEqual({ width: 198, height: 104 })
  })
})

it('says why an image was not kept', () => {
  expect(lostReason({ lost: 'too-large', bytes: 38 * 1024 * 1024 })).toBe('too large, 38.0 MB')
  expect(lostReason({ lost: 'unknown-type', bytes: 3 })).toBe('not a PNG, JPEG, GIF or WebP')
})

describe('turnPages', () => {
  it('gives each server one frame, its calls in order, and their images no row of their own', () => {
    const page = (server: string) => ({ page: { server } })
    const turn = turnOf([
      call('t1', 'mcp__claude_ai_Mobbin__search_screens', [kept('a')], { input: { query: 'scheduled tasks' }, ...page('claude.ai Mobbin') }),
      call('t2', 'mcp__figma__frame', undefined, page('figma')),
      call('t3', 'mcp__claude_ai_Mobbin__search_screens', undefined, { input: { query: 'cron jobs' }, ...page('claude.ai Mobbin') }),
      call('t4', 'mcp__shots__take', [kept('b')]),
      call('task', 'Agent'),
      call('t5', 'mcp__figma__frame', undefined, { parent: 'task', ...page('figma') }),
      answer,
      end
    ])
    expect(turnPages(turn).map(({ server, calls }) => [server, calls.map((c) => c.id)])).toEqual([
      ['claude.ai Mobbin', ['t1', 't3']],
      ['figma', ['t2']]
    ])
    expect(turnImages(turn).map(({ name }) => name)).toEqual(['mcp__shots__take'])
  })
})
