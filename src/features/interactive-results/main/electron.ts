import { protocol, webFrameMain, type BrowserWindow } from 'electron'
import type { Emitter } from '../../../shared/ipc-contract'
import type { InteractiveResultsEvents } from '../shared'
import { RESULT_SCHEME, type ResultPages } from './pages'
import { watchPages } from './watch'

/** Serves `renshi-result://` on the window's session only (at ready). */
export const serveResultPages = (pages: ResultPages) => protocol.handle(RESULT_SCHEME, (request) => pages.serve(request))

/** Watches a window's result pages (`watch.ts`), from its creation to its end. */
export function watchResultPages(win: BrowserWindow, pages: ResultPages, events: Emitter<InteractiveResultsEvents>) {
  const contents = win.webContents
  watchPages(
    {
      place: () => ({ ...win.getContentBounds(), zoom: contents.getZoomFactor() }),
      focusedFrame: () => contents.focusedFrame,
      onMouse: (heard) => contents.on('before-mouse-event', (_event, mouse) => heard(mouse)),
      onKey: (heard) => contents.on('before-input-event', (_event, input) => heard(input)),
      onFrameShown: (heard) =>
        contents.on('did-frame-navigate', (_event, url, _code, _status, isMainFrame, processId, routingId) => {
          if (!isMainFrame) heard(url, webFrameMain.fromId(processId, routingId))
        }),
      onFrameFailed: (heard) =>
        contents.on('did-fail-load', (_event, _code, _description, url, isMainFrame) => {
          if (!isMainFrame) heard(url)
        }),
      every(ms, run) {
        const timer = setInterval(run, ms)
        timer.unref()
        return () => clearInterval(timer)
      }
    },
    { has: (url) => pages.has(url), isAddress: (url) => url.startsWith(`${RESULT_SCHEME}://`) },
    { input: (input) => events.input({ input }), failed: (url, reason) => events.failed({ url, reason }) }
  )
}
