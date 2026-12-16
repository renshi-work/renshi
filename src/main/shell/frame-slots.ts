import { protocol, type CustomScheme, type WebContents, type WebFrameMain } from 'electron'
import { frameRules, type FrameKind } from './frame-kinds'

/**
 * Fills Electron's three single slots for the window's frames: the privileged schemes (one call, before `ready`: `schemes`
 * are those of no kind), then, with the guard returned, a window's permission handlers and its frames' navigations
 * (frame-kinds.ts has the rules). Only the window's session: the session browsers have partitions of their own.
 */
export function claimFrameSlots(schemes: CustomScheme[], kinds: FrameKind[]): (contents: WebContents) => void {
  protocol.registerSchemesAsPrivileged([...schemes, ...kinds.map(({ scheme, privileges }) => ({ scheme, privileges }))])
  const rules = frameRules(kinds)

  return (contents) => {
    contents.session.setPermissionRequestHandler((_contents, permission, callback, details) =>
      callback(rules.permissionAllowed(permission, details.requestingUrl))
    )
    contents.session.setPermissionCheckHandler((_contents, permission, origin, details) =>
      rules.permissionAllowed(permission, origin, details.requestingUrl)
    )
    const check = (details: { url: string; isMainFrame: boolean; frame: WebFrameMain | null; initiator?: WebFrameMain | null; preventDefault(): void }) => {
      const initiator = details.initiator ?? undefined
      const allowed = rules.navigationAllowed({
        url: details.url,
        isMainFrame: details.isMainFrame,
        frameUrl: urlOf(details.frame),
        initiatorUrl: urlOf(initiator),
        byMainFrame: isMain(initiator)
      })
      if (!allowed) details.preventDefault()
    }
    contents.on('will-frame-navigate', check)
    contents.on('will-redirect', check)
  }
}

// A frame gone meanwhile throws on these.
function urlOf(frame: WebFrameMain | null | undefined) {
  try {
    return frame?.url
  } catch {
    return undefined
  }
}

function isMain(frame: WebFrameMain | undefined) {
  try {
    return !!frame && frame.parent === null
  } catch {
    return false
  }
}
