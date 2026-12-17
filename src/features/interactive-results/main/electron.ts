import { protocol, webFrameMain, type BrowserWindow } from 'electron'
import type { Emitter } from '../../../shared/ipc-contract'
import type { InteractiveResultsEvents } from '../shared'
import { RESULT_SCHEME, type ResultPages } from './pages'
import { imageError, imageStatus, watchPages, type ImageEvent } from './watch'

/** The address of the frame an image request came from; Electron throws on one that is gone. */
function requester(details: { resourceType: string; frame?: { url: string } | null }): string | undefined {
  if (details.resourceType !== 'image') return undefined
  try {
    return details.frame?.url
  } catch {
    return undefined
  }
}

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
      // The window's session has no other request listener: Electron keeps one per event, a second would replace these.
      onImage(heard) {
        const tell = (url: string | undefined, event: ImageEvent, id: number) => url?.startsWith(`${RESULT_SCHEME}://`) && heard(url, event, id)
        const filter = { urls: ['https://*/*'], types: ['image' as const] }
        contents.session.webRequest.onBeforeRequest(filter, (details, go) => {
          tell(requester(details), 'started', details.id)
          go({})
        })
        contents.session.webRequest.onCompleted(filter, (details) => tell(requester(details), imageStatus(details.statusCode), details.id))
        contents.session.webRequest.onErrorOccurred(filter, (details) => tell(requester(details), imageError(details.error), details.id))
      },
      later(ms, run) {
        setTimeout(run, ms).unref()
      },
      every(ms, run) {
        const timer = setInterval(run, ms)
        timer.unref()
        return () => clearInterval(timer)
      }
    },
    { has: (url) => pages.has(url), isAddress: (url) => url.startsWith(`${RESULT_SCHEME}://`), judgesPictures: (url) => pages.judgesPictures(url) },
    { input: (input) => events.input({ input }), failed: (url, reason) => events.failed({ url, reason }) }
  )
}
