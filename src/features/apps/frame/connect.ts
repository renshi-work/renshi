import type { FrameConnect } from '../shared/frame'

const CONNECT = 'renshi:connect' satisfies FrameConnect['type']

type MessageTarget = Pick<Window, 'addEventListener' | 'removeEventListener'>

/**
 * The frame's one way in: the first `connect` its parent (Renshi's window) posts, carrying the port every op goes over
 * afterwards (shared/frame.ts). A message from anything but the parent, or without a port, is ignored, and once
 * connected the frame hears no other window message.
 */
export function awaitParent(target: MessageTarget, parent: unknown): Promise<MessagePort> {
  return new Promise((resolve) => {
    const hear = (event: MessageEvent) => {
      const port = event.ports[0]
      if (event.source !== parent || (event.data as Partial<FrameConnect> | null)?.type !== CONNECT || !port) return
      target.removeEventListener('message', hear)
      resolve(port)
    }
    target.addEventListener('message', hear)
  })
}
