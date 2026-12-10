import { beforeAll, describe, expect, it, vi } from 'vitest'
import { APP_OBJECT_DRAG_TYPE } from '../../../../features/apps/shared'
import type * as FileAttach from './use-file-attach'

/** Something any property of which, called or not, answers again: what the modules read when they load. */
const anything: unknown = new Proxy(() => anything, { get: () => anything })

let attach: typeof FileAttach
beforeAll(async () => {
  vi.stubGlobal('window', { api: anything, addEventListener: () => undefined })
  attach = await import('./use-file-attach')
})

describe("the composer's drops", () => {
  it("takes an app's item even when the browser adds a link's text to it (dragged by a link inside the item)", () => {
    expect(attach.composerTakesDrop(['text/uri-list', 'text/plain', 'text/html', APP_OBJECT_DRAG_TYPE])).toBe(true)
  })

  it('takes files, and leaves plain text to the message box', () => {
    expect(attach.composerTakesDrop(['Files'])).toBe(true)
    expect(attach.composerTakesDrop(['text/plain'])).toBe(false)
  })
})
