// A scripted ACP agent for acp.test.ts: the SDK's agent side over stdio. FAKE_ACP_CAPS (JSON) sets its capabilities,
// FAKE_ACP_LOG is a file it appends each request and notification it receives to (one JSON line each), and the prompt's
// text picks what a turn does: "chunks", "tool", "permission", "ownperm" (a permission for one of the app's tools), "wait"
// (until cancelled), "die", "usage", "echo", "picture" (a
// call whose image comes in an early update, its last one without). Caps: `resume` / `load` (session/resume, session/load), `resumable` (the
// session ids either accepts), `refuseWith` ('internal': a refusal as an internal error, not invalid params).
import { appendFileSync } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import { agent, methods, ndJsonStream, PROTOCOL_VERSION, RequestError } from '@agentclientprotocol/sdk'

const caps = { resume: true, load: false, http: true, image: false, close: true, resumable: [], refuseWith: 'invalid', ownServer: 'qa', ...JSON.parse(process.env.FAKE_ACP_CAPS || '{}') }
const log = (entry) => process.env.FAKE_ACP_LOG && appendFileSync(process.env.FAKE_ACP_LOG, `${JSON.stringify(entry)}\n`)

let model = 'm1'
let effort = 'high'
let counter = 0
const cancels = new Map()
/** Sessions whose prompt in progress was cancelled. */
const cancelled = new Set()

const options = () => [
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: model, options: [{ value: 'm1', name: 'M1' }, { value: 'm2', name: 'M2' }] },
  { id: 'effort', name: 'Effort', category: 'thought_level', type: 'select', currentValue: effort, options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] }
]

function refuseUnknown(sessionId) {
  if (caps.resumable.includes(sessionId)) return
  if (caps.refuseWith === 'internal') throw RequestError.internalError(undefined, `session not found: ${sessionId}`)
  throw RequestError.invalidParams(undefined, `session is not resumable: ${sessionId}`)
}

const app = agent({ name: 'fake' })
  .onRequest(methods.agent.initialize, ({ params }) => {
    log({ method: 'initialize', params })
    return {
      protocolVersion: PROTOCOL_VERSION,
      agentCapabilities: {
        mcpCapabilities: { http: caps.http },
        promptCapabilities: { image: caps.image },
        sessionCapabilities: { ...(caps.resume && { resume: {} }), ...(caps.close && { close: {} }) },
        loadSession: caps.load
      },
      authMethods: []
    }
  })
  .onRequest(methods.agent.session.new, ({ params }) => {
    log({ method: 'session/new', params })
    return { sessionId: `s${process.pid}-${++counter}`, configOptions: options() }
  })
  .onRequest(methods.agent.session.resume, ({ params }) => {
    log({ method: 'session/resume', params })
    refuseUnknown(params.sessionId)
    return { configOptions: options() }
  })
  .onRequest(methods.agent.session.load, ({ params }) => {
    log({ method: 'session/load', params })
    refuseUnknown(params.sessionId)
    return { configOptions: options() }
  })
  .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
    log({ method: 'session/set_config_option', params })
    if (params.configId === 'model') model = params.value
    else effort = params.value
    return { configOptions: options() }
  })
  .onRequest(methods.agent.session.close, ({ params }) => {
    log({ method: 'session/close', params })
    return {}
  })
  .onNotification(methods.agent.session.cancel, ({ params }) => {
    log({ method: 'session/cancel', params })
    cancelled.add(params.sessionId)
    cancels.get(params.sessionId)?.()
  })
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    log({ method: 'session/prompt', params })
    const { sessionId } = params
    cancelled.delete(sessionId)
    const text = params.prompt.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
    const update = (u) => client.notify(methods.client.session.update, { sessionId, update: u })
    const say = (t, messageId = `msg-${++counter}`) => update({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: t } })
    if (text.includes('die')) {
      process.stderr.write('boom: the fake agent crashed\n')
      process.exit(3)
    }
    if (text.includes('chunks')) {
      await say('Hello ', 'one')
      await say('world', 'one')
      await say('Second', 'two')
    }
    if (text.includes('usage')) await update({ sessionUpdate: 'usage_update', used: 10, size: 100 })
    if (text.includes('tool')) {
      await update({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'bash', kind: 'other', status: 'in_progress', rawInput: { command: 'ls', description: 'List files' } })
      await update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'a.txt' } }] })
      await update({ sessionUpdate: 'tool_call', toolCallId: 'call-2', title: 'mcp__qa__record_check', kind: 'other', status: 'in_progress', rawInput: { title: 'x' } })
      await update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-2', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'nope' } }] })
    }
    if (text.includes('picture')) {
      const call = { sessionUpdate: 'tool_call_update', toolCallId: 'call-3' }
      await update({ sessionUpdate: 'tool_call', toolCallId: 'call-3', title: 'mcp__shots__take', kind: 'other', status: 'in_progress', rawInput: {} })
      await update({ ...call, status: 'in_progress', content: [{ type: 'content', content: { type: 'image', data: 'aW1n', mimeType: 'image/png' } }] })
      await update({ ...call, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: '1 screen' } }] })
      await update({ sessionUpdate: 'tool_call', toolCallId: 'call-4', title: 'mcp__shots__take', kind: 'other', status: 'completed', rawInput: {}, content: [] })
    }
    if (text.includes('permission')) {
      const id = `perm-${++counter}`
      await update({ sessionUpdate: 'tool_call', toolCallId: id, title: 'write', kind: 'other', status: 'in_progress', rawInput: { file_path: text.includes('wait') ? '/elsewhere/y.txt' : '/elsewhere/x.txt', content: 'hi', justification: 'Outside the folder' } })
      const { outcome } = await client.request(methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: id },
        options: [
          { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
        ]
      })
      await say(`outcome:${outcome.outcome === 'selected' ? outcome.optionId : 'cancelled'}`)
    }
    if (text.includes('ownperm')) {
      const id = `own-${++counter}`
      await update({ sessionUpdate: 'tool_call', toolCallId: id, title: `mcp__${caps.ownServer}__record_check`, kind: 'other', status: 'in_progress', rawInput: { title: 'x' } })
      const { outcome } = await client.request(methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: id },
        options: [
          { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
        ]
      })
      await say(`outcome:${outcome.outcome === 'selected' ? outcome.optionId : 'cancelled'}`)
    }
    if (text.includes('echo')) {
      const images = params.prompt.filter((b) => b.type === 'image').length
      await say(`got:${text}|images:${images}|model:${model}|effort:${effort}`)
    }
    if (text.includes('wait')) {
      if (!cancelled.has(sessionId)) await new Promise((resolve) => cancels.set(sessionId, resolve))
      return { stopReason: 'cancelled' }
    }
    if (text.includes('fail')) throw RequestError.internalError(undefined, 'turn failed: no API key for provider route "x"')
    return { stopReason: 'end_turn' }
  })

app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
