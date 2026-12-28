import './zod-config'
import { AppBridge, type McpUiHostCapabilities, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import { LIMITS, type ResultFailure, type ResultOutcome } from '../shared'
import { jsonSize } from './json-size'
import type { PageRequests } from './requests'
import { FrameTransport, type FrameTransportOptions } from './transport'

/**
 * The one file that knows `@modelcontextprotocol/ext-apps` (pinned exactly, built on MCP SDK 2:
 * `@modelcontextprotocol/client` and `core`): MCP Apps' host side for one page. It is given no MCP client, so it
 * forwards nothing by itself, and what is not set here (sampling, the agent's context, downloads, another display mode)
 * is answered with a refusal.
 */

export type PageContext = McpUiHostContext

export interface BridgeOptions extends Omit<FrameTransportOptions, 'onFlood'> {
  context: PageContext
  /** What the page is told it may ask for. */
  offers: { links: boolean; drafts: boolean; tools: boolean; resources: boolean }
  requests: PageRequests
  input: Record<string, unknown>
  /** The page said it is ready: it has its input, and its result if there is one. */
  onReady: () => void
  /** The height it asks for, as sent. */
  onHeight: (height: number) => void
  onFailed: (reason: ResultFailure) => void
}

export class ResultBridge {
  private app: AppBridge
  private ready = false
  private outcome?: ResultOutcome
  private told = false
  private context: PageContext

  constructor(private options: BridgeOptions) {
    const { offers, requests } = options
    this.context = options.context
    const capabilities: McpUiHostCapabilities = {
      ...(offers.links && { openLinks: {} }),
      ...(offers.drafts && { message: { text: {} } }),
      ...(offers.tools && { serverTools: {} }),
      ...(offers.resources && { serverResources: {} })
    }
    this.app = new AppBridge(null, { name: 'Renshi', version: '1' }, capabilities, { hostContext: options.context })
    /** Nothing is done for a page before its handshake is over. */
    const asked = <A extends unknown[], R>(run: (...args: A) => Promise<R>) => (...args: A) =>
      this.ready ? run(...args) : Promise.reject(new Error('Not initialized.'))
    this.app.onopenlink = asked(async ({ url }) => {
      await requests.openLink(url)
      return {}
    })
    this.app.onmessage = asked(async ({ role, content }) => {
      await requests.draft(role, content)
      return {}
    })
    this.app.oncalltool = asked(async (call) => (await requests.callTool(call.name, call.arguments)) as never)
    this.app.onreadresource = asked(async ({ uri }) => (await requests.readResource(uri)) as never)
    this.app.onsizechange = ({ height }) => {
      if (this.ready && height !== undefined && Number.isFinite(height)) options.onHeight(height)
    }
    this.app.oninitialized = () => {
      if (this.ready) return
      this.ready = true
      // What changed since the page was told, during its handshake.
      this.app.setHostContext(this.context)
      if (jsonSize(options.input, LIMITS.resultSize) === undefined) return options.onFailed('too-large')
      this.tell(this.app.sendToolInput({ arguments: options.input }))
      this.sendOutcome()
      options.onReady()
    }
  }

  /** Listens to the page; before its address is set, so nothing it says is missed. */
  async connect() {
    const { target, origin, receiver, now, onFailed } = this.options
    await this.app.connect(new FrameTransport({ target, origin, receiver, now, onFlood: () => onFailed('flood') }))
  }

  /** How the call ended: given once, whenever it does. */
  end(outcome: ResultOutcome) {
    this.outcome ??= outcome
    this.sendOutcome()
  }

  /** The theme, the width: only what changed is sent. */
  update(context: PageContext) {
    this.context = context
    if (this.ready) this.app.setHostContext(context)
  }

  /** Tells the page it is closing and waits for its answer, half a second at most; then nothing is heard of it. */
  async close() {
    if (this.ready) {
      const timeout = new Promise((resolve) => setTimeout(resolve, LIMITS.teardownMs))
      await Promise.race([this.app.teardownResource({}, { timeout: LIMITS.teardownMs }).catch(() => undefined), timeout])
    }
    this.drop()
  }

  /** Stops listening at once. */
  drop() {
    this.ready = false
    this.tell(this.app.close())
  }

  private sendOutcome() {
    if (!this.ready || !this.outcome || this.told) return
    this.told = true
    if ('cancelled' in this.outcome) return this.tell(this.app.sendToolCancelled({ reason: this.outcome.cancelled }))
    if (jsonSize(this.outcome.result, LIMITS.resultSize) === undefined) return this.options.onFailed('too-large')
    this.tell(this.app.sendToolResult(this.outcome.result as never))
  }

  /** A page that left meanwhile hears nothing, and that is all. */
  private tell(sent: Promise<void>) {
    sent.catch(() => undefined)
  }
}
