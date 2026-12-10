import { describe, expect, it, vi } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Recording, ScreenshotSave } from '../shared'
import { capturesHandlers, type CapturesHandlersDeps } from './handlers'
import type { SessionCaptures } from './session-captures'

const B1 = 'b1' as BrowserId
const C1 = 'c1' as ChatId
const C2 = 'c2' as ChatId

function setup(captures: Partial<SessionCaptures>, open = true) {
  const deps = {
    browserCaptures: vi.fn(() => (open ? (captures as SessionCaptures) : undefined)),
    chatCaptures: vi.fn(() => captures as SessionCaptures),
    focusWindow: vi.fn(),
    captureTarget: vi.fn((chatId: ChatId | null) => (chatId === null ? 'new' : chatId === C1 ? 'on_screen' : 'other')),
    track: vi.fn()
  } satisfies CapturesHandlersDeps
  return { deps, handlers: capturesHandlers(deps) }
}

describe('capturesHandlers', () => {
  it('says a closed browser is closed, and cancelling there does nothing', async () => {
    const { handlers } = setup({}, false)
    await expect(handlers.pick(B1)).rejects.toThrow('That browser is closed.')
    await expect(handlers.cancelPick(B1)).resolves.toBeUndefined()
    await expect(handlers.cancelScreenshot(B1)).resolves.toBeUndefined()
  })

  it('gives the window the keyboard before freezing the page for a screenshot', async () => {
    const startScreenshot = vi.fn(async () => ({ image: 'data:', page: {} as never }))
    const { deps, handlers } = setup({ startScreenshot })
    await handlers.startScreenshot(B1)
    expect(deps.focusWindow).toHaveBeenCalled()
    expect(startScreenshot).toHaveBeenCalledWith(B1)
  })

  it('counts each capture kept, with where it went', async () => {
    const shot = { scope: 'area', edit: { marks: [{}, {}] } } as unknown as ScreenshotSave
    const { deps, handlers } = setup({
      saveAnnotation: vi.fn(() => ({}) as never),
      saveScreenshot: vi.fn(() => ({}) as never),
      stopRecording: vi.fn(async (_id: BrowserId, _video: unknown, target?: ChatId | null) =>
        target === null ? ({} as Recording) : ({ capturedIn: target ?? C2 } as Recording)
      )
    })
    await handlers.saveComment(B1, C1, 'Too small')
    await handlers.saveScreenshot(B1, null, shot)
    await handlers.stopRecording(B1, { data: new Uint8Array([1]), ext: 'mp4' })
    await handlers.stopRecording(B1, null, null)
    expect(deps.track.mock.calls).toEqual([
      ['capture_added', { kind: 'comment', target: 'on_screen' }],
      ['capture_added', { kind: 'screenshot', scope: 'area', marks: 2, target: 'new' }],
      ['capture_added', { kind: 'recording', video: true, target: 'other' }],
      ['capture_added', { kind: 'recording', video: false, target: 'new' }]
    ])
  })

  it("starts a recording and edits screenshots through the chat's session", async () => {
    const startRecording = vi.fn(async () => {})
    const updateScreenshot = vi.fn(() => ({}) as never)
    const { deps, handlers } = setup({ startRecording, updateScreenshot })
    await handlers.startRecording(B1, C2)
    await handlers.updateScreenshot(C1, 'shot-1', {} as ScreenshotSave)
    expect(deps.chatCaptures.mock.calls).toEqual([[C2], [C1]])
    expect(startRecording).toHaveBeenCalledWith(B1, C2)
    expect(updateScreenshot).toHaveBeenCalledWith(C1, 'shot-1', {})
  })
})
