import { describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import { canSend, newDraft, reportOf, type FeedbackDraft } from './feedback-store'

const CHAT = 'c1' as ChatId

const shot = (n: number) => ({
  id: `s${n}`,
  png: new Uint8Array([n]),
  url: `data:image/png;base64,${n}`,
  original: 'data:image/png;base64,original',
  edit: { crop: { x: 0, y: 0, w: 10, h: 10 }, marks: [], cssPerPx: 1 }
})

const draft = (patch: Partial<FeedbackDraft> = {}): FeedbackDraft => ({ ...newDraft('sidebar'), message: ' It froze ', shots: [shot(1), shot(2)], ...patch })

describe('a feedback draft', () => {
  it('starts with every row on but This chat, and the error row only with an error', () => {
    expect(newDraft('sidebar').rows).toEqual({ screenshot: true, system: true, agents: true, errors: true, log: true, chat: false, error: false })
    expect(newDraft('turn-error', 'boom').rows.error).toBe(true)
  })

  it('sends only the flattened pictures, never the original or the marks', () => {
    const report = reportOf(draft(), '', null)
    expect(report.screenshots).toEqual([new Uint8Array([1]), new Uint8Array([2])])
    expect(JSON.stringify(report)).not.toContain('original')
    expect(report).not.toHaveProperty('email')
  })

  it('leaves out the rows that are off', () => {
    const d = draft({ error: 'boom', rows: { screenshot: false, system: true, agents: false, errors: true, log: false, chat: false, error: false } })
    expect(reportOf(d, ' ana@example.com ', CHAT)).toEqual({
      entry: 'sidebar',
      message: 'It froze',
      email: 'ana@example.com',
      screenshots: [],
      include: { system: true, agents: false, errors: true, log: false }
    })
  })

  it('sends the chat only when its row is on and a chat is on screen', () => {
    const d = draft({ turns: 3, rows: { ...newDraft('sidebar').rows, chat: true } })
    expect(reportOf(d, '', CHAT).chat).toEqual({ chatId: CHAT, turns: 3 })
    expect(reportOf(d, '', null).chat).toBeUndefined()
  })

  it('can be sent with words, or about an error without them', () => {
    expect(canSend(draft({ message: '  ' }))).toBe(false)
    expect(canSend(draft())).toBe(true)
    const fromError = { ...newDraft('turn-error', 'boom'), message: '' }
    expect(canSend(fromError)).toBe(true)
    expect(canSend({ ...fromError, rows: { ...fromError.rows, error: false } })).toBe(false)
  })
})
