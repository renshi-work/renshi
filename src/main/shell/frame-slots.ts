import { protocol, type CustomScheme, type WebContents, type WebFrameMain } from 'electron'
import { frameRules, type FrameKind, type FrameNode } from './frame-kinds'

/**
 * Fills Electron's three single slots for the window's frames: the privileged schemes (one call, before `ready`: `schemes`
 * are those of no kind), then, with the guard returned, a window's permission handlers and its frames' navigations
 * (frame-kinds.ts has the rules). Only the window's session: the session browsers have partitions of their own.
 */
export function claimFrameSlots(schemes: CustomScheme[], kinds: FrameKind[]): (contents: WebContents) => void {
  protocol.registerSchemesAsPrivileged([...schemes, ...kinds.map(({ scheme, privileges }) => ({ scheme, privileges }))])
  const rules = frameRules(kinds)

  return (contents) => {
    const frames = () => frameNodes(contents)
    contents.session.setPermissionRequestHandler((_contents, permission, callback, { requestingUrl, isMainFrame }) =>
      callback(rules.permissionAllowed({ permission, url: requestingUrl, isMainFrame, frames }))
    )
    contents.session.setPermissionCheckHandler((_contents, permission, origin, { requestingUrl, embeddingOrigin, isMainFrame }) =>
      rules.permissionAllowed({ permission, url: requestingUrl, origin, isMainFrame, embedder: embeddingOrigin, frames })
    )
    const check = (details: { url: string; isMainFrame: boolean; frame: WebFrameMain | null; initiator?: WebFrameMain | null; preventDefault(): void }) => {
      const initiator = details.initiator ?? undefined
      const allowed = rules.navigationAllowed({
        url: details.url,
        isMainFrame: details.isMainFrame,
        frameUrl: urlOf(details.frame),
        initiatorUrl: urlOf(initiator),
        byMainFrame: isMain(initiator),
        ancestorUrls: ancestorUrls(details.frame)
      })
      if (!allowed) details.preventDefault()
    }
    contents.on('will-frame-navigate', check)
    contents.on('will-redirect', check)
  }
}

// A frame gone meanwhile throws on these.

/** The window's frames, those still there. */
function frameNodes(contents: WebContents): FrameNode[] {
  const nodes: FrameNode[] = []
  const add = (frame: WebFrameMain, parent: FrameNode | null) => {
    try {
      const node = { url: frame.url, parent }
      nodes.push(node)
      for (const child of frame.frames) add(child, node)
    } catch {
      // Gone, its process too.
    }
  }
  if (!contents.isDestroyed()) add(contents.mainFrame, null)
  return nodes
}

function ancestorUrls(frame: WebFrameMain | null): string[] {
  const urls: string[] = []
  try {
    for (let above = frame?.parent; above; above = above.parent) urls.push(above.url)
  } catch {
    // What was read stands.
  }
  return urls
}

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
