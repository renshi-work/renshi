import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_TRACING, type TracingSettings, type TracingSettingsPart, type TracingState } from '../shared'
import { tracingExporter } from './exporter'
import { createTracing, type TracingSecrets } from './service'

/** A local OTLP stand-in: answers each POST with `status`, keeps what it got. */
interface Received {
  path: string
  headers: IncomingHttpHeaders
  body: Buffer
}

let server: Server
let port: number
let status = 200
let received: Received[] = []

beforeEach(async () => {
  status = 200
  received = []
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      received.push({ path: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks) })
      res.statusCode = status
      res.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
})

function fakeSecrets(saved: Record<string, string>): TracingSecrets {
  return {
    get: (id) => saved[id],
    has: (id) => !!saved[id],
    ids: () => Object.keys(saved),
    set: (id, value) => {
      if (value) saved[id] = value
      else delete saved[id]
    },
    onChange: () => () => {}
  }
}

function tracingWith(tracing: Partial<TracingSettings>, keys: Record<string, string> = {}) {
  const settings: TracingSettingsPart = { tracing: { ...DEFAULT_TRACING, ...tracing }, projects: {} }
  const states: TracingState[] = []
  const service = createTracing({
    settings: () => settings,
    onSettingsChange: () => undefined,
    secrets: fakeSecrets(keys),
    appVersion: '9.9.9',
    changed: (state) => states.push(state),
    // A short time-out: a closed port is retried until it runs out.
    exporter: (destination, record) => tracingExporter(destination, record, 1500)
  })
  return { service, states }
}

const at = (path: string) => `http://127.0.0.1:${port}${path}`

describe('the test trace through the OTLP exporter', () => {
  it('posts protobuf to the address, with Langfuse headers, and the test turn in the body', async () => {
    const { service, states } = tracingWith({ tool: 'langfuse', tools: { langfuse: { url: at('/api/public/otel/v1/traces'), project: 'proj-1' } } }, { 'langfuse:secretKey': 'sk-lf-test' })
    const result = await service.sendTest()
    expect(result).toMatchObject({ ok: true, test: true })
    expect(received).toHaveLength(1)
    const [got] = received
    expect(got.path).toBe('/api/public/otel/v1/traces')
    expect(got.headers['content-type']).toBe('application/x-protobuf')
    expect(got.headers.authorization).toBe('Bearer sk-lf-test')
    expect(got.headers['langfuse-project-id']).toBe('proj-1')
    expect(got.headers['x-langfuse-ingestion-version']).toBe('4')
    const body = got.body.toString('latin1')
    expect(body).toContain('Renshi test trace')
    expect(body).toContain('execute_tool Read')
    expect(body).toContain('renshi')
    expect(states.at(-1)).toMatchObject({ testing: false, status: { ok: true } })
    expect(states.some((s) => s.testing)).toBe(true)
  })

  it("sends LangSmith's and Other's headers", async () => {
    await tracingWith({ tool: 'langsmith', tools: { langsmith: { url: at('/otel/v1/traces'), project: 'renshi' } } }, { 'langsmith:apiKey': 'lsv2' }).service.sendTest()
    expect(received[0].headers).toMatchObject({ 'x-api-key': 'lsv2', 'langsmith-project': 'renshi' })
    await tracingWith({ tool: 'other', tools: { other: { url: at('/v1/traces'), headers: ['x-bt-parent'] } } }, { 'other:header:x-bt-parent': 'project_name:r' }).service.sendTest()
    expect(received[1].headers['x-bt-parent']).toBe('project_name:r')
  })

  it('records a refused key, a wrong path and a closed port', async () => {
    status = 401
    expect((await tracingWith({ tool: 'phoenix', tools: { phoenix: { url: at('/v1/traces') } } }).service.sendTest()).failure).toMatchObject({ kind: 'refused', status: 401 })
    status = 404
    const { service, states } = tracingWith({ tool: 'phoenix', tools: { phoenix: { url: at('/v1/traces') } } })
    expect((await service.sendTest()).failure).toMatchObject({ kind: 'not-found', status: 404, where: `127.0.0.1:${port}/v1/traces` })
    expect(states.at(-1)?.status?.ok).toBe(false)
    await new Promise((resolve) => server.close(resolve))
    server.listen(0)
    const closed = await tracingWith({ tool: 'phoenix', tools: { phoenix: { url: at('/v1/traces') } } }).service.sendTest()
    expect(closed.failure).toMatchObject({ kind: 'unreachable', statusText: 'Connection refused' })
  }, 15_000)

  it('refuses to test a tool that lacks its key', async () => {
    await expect(tracingWith({ tool: 'langsmith' }).service.sendTest()).rejects.toThrow('Fill in the connection first.')
  })
})

describe('keys', () => {
  it("takes a tool's own key fields and Other's headers, nothing else", () => {
    const keys: Record<string, string> = {}
    const { service } = tracingWith({}, keys)
    service.setSecret('langfuse', 'secretKey', 'sk')
    service.setSecret('other', 'header:Authorization', 'Bearer b')
    expect(keys).toEqual({ 'langfuse:secretKey': 'sk', 'other:header:Authorization': 'Bearer b' })
    expect(() => service.setSecret('langfuse', 'publicKey', 'pk')).toThrow()
    expect(() => service.setSecret('langsmith', 'header:x', 'v')).toThrow()
    expect(() => service.setSecret('other', 'header:bad name', 'v')).toThrow()
    expect(service.state().secrets).toEqual(['langfuse:secretKey', 'other:header:Authorization'])
  })
})
