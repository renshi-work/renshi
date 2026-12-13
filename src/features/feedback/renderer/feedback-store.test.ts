import { describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { FeedbackEntry } from '../../../shared/core/feedback'
import { canSend, newDraft, reportOf, type FeedbackDraft } from './feedback-store'

const CHAT = 'c1' as ChatId

const shot = (n: number) => ({
  id: `s${n}`,
  png: new Uint8Array([n]),
  url: `data:image/png;base64,${n}`,
  original: 'data:image/png;base64,original',
  edit: { crop: { x: 0, y: 0, w: 10, h: 10 }, marks: [], cssPerPx: 1 }
})

const CLIP = { data: new Uint8Array([5]), type: 'video/mp4' as const, url: 'blob:x', ms: 4000 }

const draft = (patch: Partial<FeedbackDraft> = {}): FeedbackDraft => ({ ...newDraft('sidebar'), message: ' It froze ', shots: [shot(1), shot(2)], ...patch })

describe('a feedback draft', () => {
  it('starts with only the app logs in it', () => {
    const fresh = newDraft('sidebar')
    expect([fresh.shots, fresh.clip, fresh.logs, fresh.chat]).toEqual([[], null, true, null])
  })

  it('sends only the flattened pictures, never the original or the marks', () => {
    const report = reportOf(draft(), '', null)
    expect(report.screenshots).toEqual([new Uint8Array([1]), new Uint8Array([2])])
    expect(JSON.stringify(report)).not.toContain('original')
    expect(report).not.toHaveProperty('email')
  })

  it('leaves out what was removed, never the error it is about', () => {
    const d = draft({ error: 'boom', shots: [], logs: false })
    expect(reportOf(d, ' ana@example.com ', CHAT)).toEqual({
      entry: 'sidebar',
      kind: 'idea',
      message: 'It froze',
      email: 'ana@example.com',
      screenshots: [],
      activity: false,
      error: 'boom'
    })
  })

  it('sends of the recording only its bytes and type, when there is one', () => {
    expect(reportOf(draft({ clip: CLIP }), '', null).recording).toEqual({ data: CLIP.data, type: 'video/mp4' })
    expect(reportOf(draft(), '', null)).not.toHaveProperty('recording')
  })

  it('sends the chat only when it was added and a chat is on screen', () => {
    const d = draft({ chat: 3 })
    expect(reportOf(d, '', CHAT).chat).toEqual({ chatId: CHAT, turns: 3 })
    expect(reportOf(d, '', null).chat).toBeUndefined()
    expect(reportOf(draft(), '', CHAT).chat).toBeUndefined()
  })

  it('is tagged a bug from a bug entry or an error, an idea otherwise', () => {
    expect(['menu-bug', 'palette-bug', 'turn-error', 'error-toast'].map((e) => newDraft(e as FeedbackEntry).kind)).toEqual(['bug', 'bug', 'bug', 'bug'])
    expect(['menu-feedback', 'palette-feedback', 'sidebar'].map((e) => newDraft(e as FeedbackEntry).kind)).toEqual(['idea', 'idea', 'idea'])
  })

  it('can be sent with words, or about an error without them', () => {
    expect(canSend(draft({ message: '  ' }))).toBe(false)
    expect(canSend(draft())).toBe(true)
    const fromError = { ...newDraft('turn-error', 'boom'), message: '' }
    expect(canSend(fromError)).toBe(true)
  })
})
