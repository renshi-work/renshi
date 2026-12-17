// First: in `pnpm dev`, React Refresh's hook before any component module (empty in a build).
import '@vitejs/plugin-react/preamble'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { ignore } from '@/lib/report'
import type { FrameStart } from '../shared/frame'
import { PageCommands } from './commands'
import { awaitParent } from './connect'
import { relayDrags } from './drag'
import { askBeforeFocus } from './focus'
import { relayHistoryButtons } from './history-buttons'
import { relayKeys, shareModality } from './keys'
import { setKitPort } from './kit/kit-port'
import { watchOverlays } from './overlays'
import { placePageBox } from './page-box'
import { FramePort } from './port'
import { loadBuild, warmKit } from './runtime/build-code'
import { FramePage } from './runtime/page'

/**
 * An app's page in its own frame (docs/adr/0007), served by main on `renshi-app://<holder>.apps.renshi/frame.html`. The kit
 * loads with the page, before Renshi connects; its components reach Renshi only through the port, never `window.api`, which a
 * frame has none of (main/frame-bundle.ts swaps the window's clients out). Then the parent's port: a spare frame gets
 * the build to load ahead (`prepare`), every frame its `start`, rendered at once.
 */
if (import.meta.env.DEV) void import('@/styles/globals.css')
void warmKit().catch(ignore)

void awaitParent(window, window.parent).then((channel) => {
  const port = new FramePort(channel)
  setKitPort(port)
  askBeforeFocus(window, port)
  const prepared = port.on('prepare', ({ build, uses }) => void loadBuild(build, uses).catch(ignore))
  const off = port.on('start', (start: FrameStart & { type: 'start' }) => {
    off()
    prepared()
    // Where Renshi keeps the page's place (geometry), its overlays, keys and drags both ways, focus rings.
    const box = placePageBox(window, port, start.geometry)
    shareModality(window, port, start.pointer)
    const root = document.createElement('div')
    document.body.append(root)
    const overlays = watchOverlays(window, port, root)
    // The page's commands (useCommands): Renshi lists them and runs one (`frame-link.ts`), their keys work here. Not in an
    // embedded page, which leaves the keyboard alone.
    const commands = new PageCommands(
      (groups) => port.tell('commands', { groups }),
      () => port.tell('shortcuts', {})
    )
    relayKeys(window, port, overlays, start.embedded ? undefined : commands)
    relayDrags(window, port)
    relayHistoryButtons(window, port)
    // In this task: a page whose code is loaded shows in the frame Renshi paints next.
    const page = createRoot(root)
    flushSync(() => page.render(createElement(FramePage, { port, start, box, commands })))
  })
}).catch(ignore)
