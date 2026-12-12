import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { KeptDraft } from '../shared'
import { KEEP_MS, keptDrafts } from './kept-draft'

const DRAFT: KeptDraft = {
  entry: 'menu-bug',
  message: 'It froze',
  email: null,
  shots: [{ png: new Uint8Array([1, 2, 3]), original: 'data:image/png;base64,AA==' }],
  rows: { screenshot: true, recording: true, activity: true, chat: false },
  turns: 1
}

const file = () => join(tmpdir(), `renshi-kept-${randomUUID()}.bin`)

describe('keptDrafts', () => {
  it('gives the draft back once, the screenshots as bytes', async () => {
    const path = file()
    const kept = keptDrafts(path)
    await kept.keep(DRAFT)
    const back = await kept.take()
    expect(back).toEqual(DRAFT)
    expect(back?.shots[0].png).toBeInstanceOf(Uint8Array)
    expect(existsSync(path)).toBe(false)
    expect(await kept.take()).toBeNull()
  })

  it('drops a draft kept too long ago', async () => {
    let now = 0
    const kept = keptDrafts(file(), () => now)
    await kept.keep(DRAFT)
    now = KEEP_MS + 1
    expect(await kept.take()).toBeNull()
  })
})
