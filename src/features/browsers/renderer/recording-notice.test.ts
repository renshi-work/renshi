import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Recording } from '../../captures/shared'
import { clearRecordingNotice, noteRecording, noticeChat, readRecordingNotice, settleRecordingNotice } from './recording-notice'

const A = 'chat-a' as ChatId
const B = 'chat-b' as ChatId
const b1 = 'b1' as BrowserId
const b2 = 'b2' as BrowserId
const recording = (id: string) => ({ kind: 'recording', id, steps: [], issues: [] }) as unknown as Recording

describe('noticeChat', () => {
  it('finds the chat whose next message holds the recording', () => {
    expect(noticeChat('r1', [{ id: A, attached: ['x'] }, { id: B, attached: ['r1'] }])).toBe(B)
  })

  it('is null once it was sent or taken off', () => {
    expect(noticeChat('r1', [{ id: A, attached: [] }, { id: B, attached: ['x'] }])).toBeNull()
  })

  it('finds it in a new chat', () => {
    const fresh = 'chat-new' as ChatId
    expect(noticeChat('r1', [{ id: A, attached: [] }, { id: fresh, attached: ['r1'] }])).toBe(fresh)
  })
})

describe('the notice store', () => {
  it('keeps a notice per browser and clears one without the others', () => {
    noteRecording(b1, recording('r1'))
    noteRecording(b2, recording('r2'))
    expect(readRecordingNotice(b1)?.recording.id).toBe('r1')
    clearRecordingNotice(b1)
    expect(readRecordingNotice(b1)).toBeUndefined()
    expect(readRecordingNotice(b2)?.recording.id).toBe('r2')
    clearRecordingNotice(b2)
  })

  it('a new Stop replaces the notice', () => {
    noteRecording(b1, recording('r1'))
    noteRecording(b1, recording('r3'))
    expect(readRecordingNotice(b1)?.recording.id).toBe('r3')
    clearRecordingNotice(b1)
  })

  it('stays until the recording is seen waiting, and ends once it waits nowhere', () => {
    noteRecording(b1, recording('r1'))
    settleRecordingNotice(b1, null)
    expect(readRecordingNotice(b1)).toBeDefined()
    settleRecordingNotice(b1, A)
    expect(readRecordingNotice(b1)?.waited).toBe(true)
    settleRecordingNotice(b1, A)
    expect(readRecordingNotice(b1)).toBeDefined()
    settleRecordingNotice(b1, null)
    expect(readRecordingNotice(b1)).toBeUndefined()
  })
})
