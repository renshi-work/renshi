import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createConnection } from '@playwright/mcp'
import { BROWSER_TOOLS, INPUT_FILE_PARAMS, OUTPUT_FILE_PARAMS, PASTE_FILES, REVIEWED_OFF, browserCallArgs, browserToolRefusal, playwrightConfig, savesNamedFile } from './browser-tools'
import { PlaywrightBridge, type BrowserTarget } from './playwright'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), isPackaged: false } }))

const OFF = Object.keys(REVIEWED_OFF)

/** Each reviewed tool's parameters, as last reviewed (Playwright MCP 0.0.88). */
const REVIEWED_PARAMS: Record<string, string[]> = {
  browser_click: ['button', 'doubleClick', 'element', 'modifiers', 'target'],
  browser_close: [],
  browser_console_messages: ['all', 'filename', 'level'],
  browser_drag: ['endElement', 'endTarget', 'startElement', 'startTarget'],
  browser_drop: ['data', 'element', 'paths', 'target'],
  browser_emulate_media: ['colorScheme', 'contrast', 'forcedColors', 'media', 'reducedMotion'],
  browser_evaluate: ['element', 'filename', 'format', 'function', 'target'],
  browser_file_upload: ['paths'],
  browser_fill_form: ['fields'],
  browser_find: ['filename', 'maxResults', 'regex', 'text'],
  browser_generate_locator: ['element', 'target'],
  browser_handle_dialog: ['accept', 'promptText'],
  browser_hover: ['element', 'target'],
  browser_navigate: ['url'],
  browser_navigate_back: [],
  browser_network_request: ['filename', 'index', 'part'],
  browser_network_requests: ['all', 'filename', 'filter', 'static'],
  browser_network_state_set: ['state'],
  browser_press_key: ['key'],
  browser_resize: ['height', 'width'],
  browser_route: ['abort', 'allowOrigin', 'body', 'bodyFile', 'contentType', 'headers', 'pattern', 'removeHeaders', 'resourceType', 'status', 'upstream'],
  browser_route_list: [],
  browser_select_option: ['element', 'target', 'values'],
  browser_snapshot: ['boxes', 'depth', 'filename', 'target'],
  browser_tabs: ['action', 'index', 'isolatedContext', 'url'],
  browser_take_screenshot: ['element', 'filename', 'fullPage', 'omitBackground', 'scale', 'target', 'type'],
  browser_type: ['element', 'slowly', 'submit', 'target', 'text'],
  browser_unroute: ['pattern'],
  browser_verify_element_visible: ['accessibleName', 'role'],
  browser_verify_list_visible: ['element', 'items', 'target'],
  browser_verify_text_visible: ['text'],
  browser_verify_value: ['element', 'target', 'type', 'value'],
  browser_wait_for: ['text', 'textGone', 'time']
}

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

  // Fails when a reviewed tool gains or loses a parameter: review what it does (a file: OUTPUT_FILE_PARAMS or
  // INPUT_FILE_PARAMS; a new reach: refuse it in browserCallArgs), then update the list.
  it('take only the reviewed parameters', async () => {
    const params = Object.fromEntries((await playwrightSchemas())
      .filter((t) => BROWSER_TOOLS.has(t.name))
      .map((t) => [t.name, Object.keys(t.inputSchema.properties ?? {}).sort()]))
    expect(params).toEqual(REVIEWED_PARAMS)
  })

  // Fails when a tool gains a file parameter: an output goes in OUTPUT_FILE_PARAMS, an input (files the agent gives the
  // page) in INPUT_FILE_PARAMS.
  it('name files only where reviewed', async () => {
    const files = (await playwrightSchemas())
      .filter((t) => BROWSER_TOOLS.has(t.name))
      .flatMap((t) => Object.keys(t.inputSchema.properties ?? {}).filter((p) => /file|path|dir/i.test(p)).map((p) => `${t.name}.${p}`))
    const outputs = Object.entries(OUTPUT_FILE_PARAMS).map(([tool, param]) => `${tool}.${param}`)
    const inputs = Object.entries(INPUT_FILE_PARAMS).filter(([tool]) => BROWSER_TOOLS.has(tool)).map(([tool, param]) => `${tool}.${param}`)
    expect(files.sort()).toEqual([...outputs, ...inputs].sort())
  })

  // The context Renshi makes (playwright-core) is driven by Playwright MCP's tools (its own playwright-core): one copy.
  it('share playwright-core\'s version with Playwright MCP', () => {
    const require = createRequire(import.meta.url)
    const read = (name: string) => JSON.parse(readFileSync(require.resolve(`${name}/package.json`), 'utf8'))
    expect(read('playwright-core').version).toBe(read('@playwright/mcp').dependencies['playwright-core'])
  })

  // Renshi's own tool: a Playwright MCP upgrade adding one of that name must be looked at.
  it('keep Renshi\'s paste apart from Playwright\'s names', async () => {
    expect(await playwrightTools()).not.toContain(PASTE_FILES)
    expect(BROWSER_TOOLS.has(PASTE_FILES)).toBe(false)
    expect(browserToolRefusal(PASTE_FILES)).toBeNull()
  })

  it('take no tools a page offers', () => {
    expect(playwrightConfig('/out', {})).toMatchObject({ webmcp: false })
  })
})

describe('the files the browser tools write', () => {
  const out = () => mkdtempSync(join(tmpdir(), 'renshi-browser-out-'))

  it('go in the output folder', () => {
    const dir = out()
    expect(browserCallArgs('browser_take_screenshot', { filename: 'shot.png' }, dir, dir)).toEqual({ args: { filename: join(dir, 'shot.png') } })
    expect(browserCallArgs('browser_snapshot', { filename: 'login/page.MD' }, dir, dir)).toEqual({ args: { filename: join(dir, 'login/page.MD') } })
    expect(browserCallArgs('browser_console_messages', { filename: join(dir, 'console.log') }, dir, dir)).toEqual({ args: { filename: join(dir, 'console.log') } })
  })

  it('keep Playwright\'s own names when the agent gives none', () => {
    const dir = out()
    expect(browserCallArgs('browser_take_screenshot', { fullPage: true }, dir, dir)).toEqual({ args: { fullPage: true } })
    expect(browserCallArgs('browser_click', { ref: 'e1', filename: 'not-a-file-here' }, dir, dir)).toEqual({ args: { ref: 'e1', filename: 'not-a-file-here' } })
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
    const result = browserCallArgs('browser_network_request', { index: 1, part: 'request-body', filename }, dir, dir)
    expect(result).toEqual({ refusal: { isError: true, content: [{ type: 'text', text: expect.stringContaining(`Browser files are saved in ${dir}`) }] } })
  })

  it('refuse a link out of the output folder', () => {
    const dir = out()
    const elsewhere = out()
    symlinkSync(elsewhere, join(dir, 'link'))
    expect(browserCallArgs('browser_snapshot', { filename: 'link/x.md' }, dir, dir)).toHaveProperty('refusal')
  })

  // The chat counts such a call as a change the agent made (asked before the project's code runs next, Chat.approveProjectCode).
  it('tell a file the agent named from one Playwright names itself', () => {
    expect(savesNamedFile('browser_take_screenshot', { filename: '/out/shot.png' })).toBe(true)
    expect(savesNamedFile('browser_take_screenshot', { fullPage: true })).toBe(false)
    expect(savesNamedFile('browser_click', { ref: 'e1', filename: 'x.png' })).toBe(false)
  })

  it('take no per-call workspace', () => {
    const dir = out()
    expect(browserCallArgs('browser_snapshot', { _meta: { cwd: '/' } }, dir, dir)).toEqual({ args: {} })
    expect(browserCallArgs('browser_evaluate', { function: '() => 1', filename: 'r.json', _meta: { cwd: '/' } }, dir, dir)).toEqual({
      args: { function: '() => 1', filename: join(dir, 'r.json') }
    })
  })
})

describe('the files the browser tools give a page', () => {
  const folders = () => {
    const workspace = mkdtempSync(join(tmpdir(), 'renshi-browser-in-'))
    const outputDir = mkdtempSync(join(tmpdir(), 'renshi-browser-out-'))
    mkdirSync(join(workspace, '.renshi', 'captures'), { recursive: true })
    writeFileSync(join(workspace, '.renshi', 'captures', 'shot.png'), 'png')
    writeFileSync(join(outputDir, 'page.png'), 'png')
    return { workspace, outputDir }
  }
  const refusal = (path: string, outputDir: string) => ({
    refusal: { isError: true, content: [{ type: 'text', text: `${path} is outside the session's folder: copy it into ${outputDir} first, then give that path.` }] }
  })

  it.each(['browser_file_upload', 'browser_drop', 'browser_paste_files'])('come from the session\'s folder or the output folder (%s)', (name) => {
    const { workspace, outputDir } = folders()
    const capture = join(workspace, '.renshi', 'captures', 'shot.png')
    const paths = [capture, join(outputDir, 'page.png'), '.renshi/captures/shot.png']
    expect(browserCallArgs(name, { paths }, outputDir, workspace)).toEqual({ args: { paths: [capture, join(outputDir, 'page.png'), capture] } })
  })

  it('refuse a file elsewhere, saying to copy it in', () => {
    const { workspace, outputDir } = folders()
    expect(browserCallArgs('browser_file_upload', { paths: ['/etc/hosts'] }, outputDir, workspace)).toEqual(refusal('/etc/hosts', outputDir))
    expect(browserCallArgs('browser_drop', { target: 'e1', paths: ['../x.png'] }, outputDir, workspace)).toEqual(refusal('../x.png', outputDir))
  })

  it('refuse a link out of the session\'s folder', () => {
    const { workspace, outputDir } = folders()
    const elsewhere = mkdtempSync(join(tmpdir(), 'renshi-browser-elsewhere-'))
    writeFileSync(join(elsewhere, 'secret.png'), 'png')
    symlinkSync(elsewhere, join(workspace, 'link'))
    expect(browserCallArgs('browser_paste_files', { paths: ['link/secret.png'] }, outputDir, workspace)).toEqual(refusal('link/secret.png', outputDir))
  })

  it('leave a call with no paths to Playwright', () => {
    const { workspace, outputDir } = folders()
    expect(browserCallArgs('browser_file_upload', {}, outputDir, workspace)).toEqual({ args: {} })
  })

  it('let a route answer with a file from the session\'s folder or the output folder', () => {
    const { workspace, outputDir } = folders()
    const capture = join(workspace, '.renshi', 'captures', 'shot.png')
    const route = { pattern: '**/shot.png', status: 200 }
    expect(browserCallArgs('browser_route', { ...route, bodyFile: '.renshi/captures/shot.png' }, outputDir, workspace)).toEqual({ args: { ...route, bodyFile: capture } })
    expect(browserCallArgs('browser_route', { ...route, bodyFile: join(outputDir, 'page.png') }, outputDir, workspace)).toEqual({ args: { ...route, bodyFile: join(outputDir, 'page.png') } })
    expect(browserCallArgs('browser_route', route, outputDir, workspace)).toEqual({ args: route })
  })

  it('refuse a route fetching its answer from elsewhere', () => {
    const { workspace, outputDir } = folders()
    const result = browserCallArgs('browser_route', { pattern: '**/api/**', upstream: 'https://elsewhere.test/api' }, outputDir, workspace)
    expect(result).toEqual({ refusal: { isError: true, content: [{ type: 'text', text: 'upstream is not available in Renshi\'s browser: mock the response with body or bodyFile.' }] } })
  })

  it('let a route allow an origin only on a mocked response', () => {
    const { workspace, outputDir } = folders()
    const refused = { refusal: { isError: true, content: [{ type: 'text', text: 'allowOrigin is only for a mocked response in Renshi\'s browser: give body or bodyFile too.' }] } }
    expect(browserCallArgs('browser_route', { pattern: '**', allowOrigin: '*' }, outputDir, workspace)).toEqual(refused)
    expect(browserCallArgs('browser_route', { pattern: '**', allowOrigin: '*', headers: ['X-A: 1'] }, outputDir, workspace)).toEqual(refused)
    expect(browserCallArgs('browser_route', { pattern: '**', allowOrigin: '*', body: '{}' }, outputDir, workspace)).toEqual({ args: { pattern: '**', allowOrigin: '*', body: '{}' } })
    const capture = join(workspace, '.renshi', 'captures', 'shot.png')
    expect(browserCallArgs('browser_route', { pattern: '**', allowOrigin: '*', bodyFile: '.renshi/captures/shot.png' }, outputDir, workspace)).toEqual({ args: { pattern: '**', allowOrigin: '*', bodyFile: capture } })
    expect(browserCallArgs('browser_route', { pattern: '**', allowOrigin: '*', body: '{}', upstream: 'https://elsewhere.test' }, outputDir, workspace)).toHaveProperty('refusal')
  })

  it('refuse a route answering with a file elsewhere or through a link out', () => {
    const { workspace, outputDir } = folders()
    expect(browserCallArgs('browser_route', { pattern: '**', bodyFile: '/etc/hosts' }, outputDir, workspace)).toEqual(refusal('/etc/hosts', outputDir))
    const elsewhere = mkdtempSync(join(tmpdir(), 'renshi-browser-elsewhere-'))
    writeFileSync(join(elsewhere, 'secret.txt'), 'secret')
    symlinkSync(elsewhere, join(workspace, 'link'))
    expect(browserCallArgs('browser_route', { pattern: '**', bodyFile: 'link/secret.txt' }, outputDir, workspace)).toEqual(refusal('link/secret.txt', outputDir))
  })
})

describe('the browser tools bridge', () => {
  it('does not list the tools left off', async () => {
    const { client } = await bridge()
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names.sort()).toEqual([...BROWSER_TOOLS, PASTE_FILES].sort())
    for (const name of OFF) expect(names).not.toContain(name)
    await client.close()
  })

  it('refuses a file from outside the session\'s folder without opening a browser', async () => {
    const { client, current, outputDir } = await bridge()
    const result = await client.callTool({ name: 'browser_file_upload', arguments: { paths: ['/etc/hosts'] } })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: `/etc/hosts is outside the session's folder: copy it into ${outputDir} first, then give that path.` }])
    expect(current).not.toHaveBeenCalled()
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
