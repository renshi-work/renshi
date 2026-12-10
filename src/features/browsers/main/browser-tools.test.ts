import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createConnection } from '@playwright/mcp'
import { BROWSER_TOOLS, OUTPUT_FILE_PARAMS, REVIEWED_OFF, browserCallArgs, playwrightConfig, savesNamedFile } from './browser-tools'
import { PlaywrightBridge, type BrowserTarget } from './playwright'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), isPackaged: false } }))

const OFF = Object.keys(REVIEWED_OFF)

/** What Playwright MCP itself lists under the bridge's config, before the bridge filters it. */
async function playwrightTools(): Promise<string[]> {
  return (await playwrightSchemas()).map((t) => t.name)
}

async function playwrightSchemas() {
  const outputDir = mkdtempSync(join(tmpdir(), 'renshi-browser-tools-'))
  const server = await createConnection(playwrightConfig(outputDir, {}), async () => {
    throw new Error('No browser.')
  })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(clientSide)
  const tools = (await client.listTools()).tools
  await client.close()
  return tools
}

/** The bridge a chat's agent talks to, with a target that fails the test if a call ever reaches a browser. */
async function bridge() {
  const workspace = mkdtempSync(join(tmpdir(), 'renshi-browser-tools-'))
  const outputDir = join(workspace, '.renshi', 'sessions', 's1', 'playwright')
  mkdirSync(outputDir, { recursive: true })
  const current = vi.fn((): ReturnType<BrowserTarget['current']> => {
    throw new Error('opened')
  })
  const wrote = vi.fn()
  const server = await new PlaywrightBridge().createServer({ current, alive: () => false, wrote }, workspace, outputDir, {})
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(clientSide)
  return { client, current, wrote, workspace, outputDir }
}

describe('the reviewed browser tools', () => {
  // Fails after a Playwright MCP upgrade that adds or drops a tool: review it, then add it to BROWSER_TOOLS or REVIEWED_OFF.
  it('cover exactly what Playwright MCP offers', async () => {
    expect((await playwrightTools()).sort()).toEqual([...BROWSER_TOOLS, ...OFF].sort())
  })

  it('leave off the tool that runs code in Renshi itself', () => {
    expect(BROWSER_TOOLS.has('browser_run_code_unsafe')).toBe(false)
    expect(OFF).toContain('browser_run_code_unsafe')
  })

  // Fails when a tool gains a file parameter: an output goes in OUTPUT_FILE_PARAMS; an input (files the agent gives the
  // page) keeps Playwright's own check that it is inside the session's folder.
  it('name files only where reviewed', async () => {
    const files = (await playwrightSchemas())
      .filter((t) => BROWSER_TOOLS.has(t.name))
      .flatMap((t) => Object.keys(t.inputSchema.properties ?? {}).filter((p) => /file|path|dir/i.test(p)).map((p) => `${t.name}.${p}`))
    const outputs = Object.entries(OUTPUT_FILE_PARAMS).map(([tool, param]) => `${tool}.${param}`)
    expect(files.sort()).toEqual([...outputs, 'browser_drop.paths', 'browser_file_upload.paths'].sort())
  })

  it('take no tools a page offers', () => {
    expect(playwrightConfig('/out', {})).toMatchObject({ webmcp: false })
  })
})

describe('the files the browser tools write', () => {
  const out = () => mkdtempSync(join(tmpdir(), 'renshi-browser-out-'))

  it('go in the output folder', () => {
    const dir = out()
    expect(browserCallArgs('browser_take_screenshot', { filename: 'shot.png' }, dir)).toEqual({ args: { filename: join(dir, 'shot.png') } })
    expect(browserCallArgs('browser_snapshot', { filename: 'login/page.MD' }, dir)).toEqual({ args: { filename: join(dir, 'login/page.MD') } })
    expect(browserCallArgs('browser_console_messages', { filename: join(dir, 'console.log') }, dir)).toEqual({ args: { filename: join(dir, 'console.log') } })
  })

  it('keep Playwright\'s own names when the agent gives none', () => {
    const dir = out()
    expect(browserCallArgs('browser_take_screenshot', { fullPage: true }, dir)).toEqual({ args: { fullPage: true } })
    expect(browserCallArgs('browser_click', { ref: 'e1', filename: 'not-a-file-here' }, dir)).toEqual({ args: { ref: 'e1', filename: 'not-a-file-here' } })
  })

  it.each([
    ['a test file', 'tests/a.spec.ts'],
    ['agent config', '.claude/settings.local.json'],
    ['a parent folder', '../x.png'],
    ['an absolute path elsewhere', '/etc/x.png'],
    ['code in the output folder', 'a.spec.ts'],
    ['a name with no extension', 'shot'],
    ['an empty name', ''],
    ['a hidden file', '.env.json']
  ])('refuse %s', (_, filename) => {
    const dir = out()
    const result = browserCallArgs('browser_network_request', { index: 1, part: 'request-body', filename }, dir)
    expect(result).toEqual({ refusal: { isError: true, content: [{ type: 'text', text: expect.stringContaining(`Browser files are saved in ${dir}`) }] } })
  })

  it('refuse a link out of the output folder', () => {
    const dir = out()
    const elsewhere = out()
    symlinkSync(elsewhere, join(dir, 'link'))
    expect(browserCallArgs('browser_snapshot', { filename: 'link/x.md' }, dir)).toHaveProperty('refusal')
  })

  // The chat counts such a call as a change the agent made (asked before the project's code runs next, Chat.approveProjectCode).
  it('tell a file the agent named from one Playwright names itself', () => {
    expect(savesNamedFile('browser_take_screenshot', { filename: '/out/shot.png' })).toBe(true)
    expect(savesNamedFile('browser_take_screenshot', { fullPage: true })).toBe(false)
    expect(savesNamedFile('browser_click', { ref: 'e1', filename: 'x.png' })).toBe(false)
  })

  it('take no per-call workspace', () => {
    const dir = out()
    expect(browserCallArgs('browser_snapshot', { _meta: { cwd: '/' } }, dir)).toEqual({ args: {} })
    expect(browserCallArgs('browser_evaluate', { function: '() => 1', filename: 'r.json', _meta: { cwd: '/' } }, dir)).toEqual({
      args: { function: '() => 1', filename: join(dir, 'r.json') }
    })
  })
})

describe('the browser tools bridge', () => {
  it('does not list the tools left off', async () => {
    const { client } = await bridge()
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names.sort()).toEqual([...BROWSER_TOOLS].sort())
    for (const name of OFF) expect(names).not.toContain(name)
    await client.close()
  })

  it.each(['browser_run_code_unsafe', 'webmcp_buy'])('refuses %s without opening a browser', async (name) => {
    const { client, current } = await bridge()
    const result = await client.callTool({ name, arguments: { code: 'async () => 1' } })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: `${name} is not available in Renshi's browser.` }])
    expect(current).not.toHaveBeenCalled()
    await client.close()
  })

  it.each(['.claude/settings.local.json', 'tests/a.spec.ts'])('refuses to write %s, without opening a browser', async (filename) => {
    const { client, current, wrote, workspace, outputDir } = await bridge()
    const result = await client.callTool({ name: 'browser_network_request', arguments: { index: 1, part: 'request-body', filename } })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: expect.stringContaining(`Browser files are saved in ${outputDir}`) }])
    expect(current).not.toHaveBeenCalled()
    expect(wrote).not.toHaveBeenCalled()
    expect(existsSync(join(workspace, filename))).toBe(false)
    await client.close()
  })

  it('sends a reviewed tool on to the chat\'s browser', async () => {
    const { client, current } = await bridge()
    const result = await client.callTool({ name: 'browser_snapshot', arguments: {} })
    expect(result.content).toEqual([{ type: 'text', text: 'opened' }])
    expect(current).toHaveBeenCalledOnce()
    await client.close()
  })
})
