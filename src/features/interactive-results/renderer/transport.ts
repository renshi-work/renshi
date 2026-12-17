import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { JSONRPCMessageSchema, type JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { LIMITS } from '../shared'
import { jsonSize } from './json-size'
import { Rate } from './rate'

export interface FrameTransportOptions {
  /** The page's window: the one sender heard and the one receiver. */
  target: Window
  /** Its origin. */
  origin: string
  /** It went far over the rate: said once. */
  onFlood: () => void
  /** Where its messages arrive: Renshi's window. */
  receiver?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  now?: () => number
}

/**
 * MCP over `postMessage` with one page. The package's own transport checks no origin and no size, posts to any origin
 * and logs every message. This one drops what is not a message of that window and origin, too large or over the rate,
 * and logs nothing: a message is the user's content.
 */
export class FrameTransport implements Transport {
  onmessage?: (message: JSONRPCMessage) => void
  onclose?: () => void
  onerror?: (error: Error) => void

  private rate: Rate
  private dropped = 0

  constructor(private options: FrameTransportOptions) {
    this.rate = new Rate(LIMITS.messageRate, LIMITS.messageBurst, options.now ?? (() => performance.now()))
  }

  async start() {
    this.receiver.addEventListener('message', this.hear)
  }

  async send(message: JSONRPCMessage) {
    this.options.target.postMessage(message, this.options.origin)
  }

  async close() {
    this.receiver.removeEventListener('message', this.hear)
    this.onclose?.()
  }

  private get receiver() {
    return this.options.receiver ?? window
  }

  private hear = ({ source, origin, data }: MessageEvent) => {
    if (source !== this.options.target || origin !== this.options.origin) return
    if (!this.rate.take()) {
      if (++this.dropped === LIMITS.floodDrops) this.options.onFlood()
      return
    }
    if (jsonSize(data, LIMITS.messageSize) === undefined) return
    const message = JSONRPCMessageSchema.safeParse(data)
    if (message.success) this.onmessage?.(message.data)
  }
}
