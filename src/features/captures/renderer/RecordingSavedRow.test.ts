import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RecordingSavedRow } from './RecordingSavedRow'

const step = { at: 0, kind: 'click', text: 'Click', url: 'https://example.com' } as const
const issue = { at: 0, kind: 'console', text: 'boom', url: 'https://example.com' } as const
const recording = { video: 'video.mp4', durationMs: 42_000, steps: [step, step, step, step, step, step], issues: [issue] }

const text = (props: Partial<Parameters<typeof RecordingSavedRow>[0]>) =>
  renderToStaticMarkup(createElement(RecordingSavedRow, { recording, chat: null, compact: false, onView: () => {}, onDismiss: () => {}, ...props }))
    .replace(/<[^>]+>/g, '')

describe('RecordingSavedRow', () => {
  it('with one chat, says the next message, the facts and the way to Captures', () => {
    expect(text({})).toBe('Recording attached to your next message0:42 · 6 steps · 1 errorView in Captures')
  })

  it('with several chats, names the chat it waits in', () => {
    const html = text({ chat: { slot: 2, name: 'Checkout bug' } })
    expect(html).toBe('Recording attached to2Checkout bug0:42 · 6 steps · 1 errorView in Captures')
  })

  it('in a narrow pane, keeps it short', () => {
    expect(text({ compact: true, chat: { slot: 2, name: 'Checkout bug' } })).toBe('Recording attachedView')
  })

  it('without a video, says so', () => {
    expect(text({ recording: { ...recording, video: undefined } })).toContain('6 steps · no video · 1 error')
  })

  it('is a status the screen reader reads, with Dismiss named', () => {
    const html = renderToStaticMarkup(createElement(RecordingSavedRow, { recording, chat: null, compact: false, onView: () => {}, onDismiss: () => {} }))
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-label="Dismiss"')
  })
})
