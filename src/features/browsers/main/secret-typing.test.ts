import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createConnection } from '@playwright/mcp'
import { chromium, type Browser } from 'playwright-core'
import { playwrightConfig } from './browser-tools'

/**
 * The agent signs in with a password it never sees: it types the variable's name, Playwright MCP (the real one, under
 * the bridge's own config) types the value into a real page. The installed Google Chrome runs it, since Playwright's
 * own browser is not downloaded by `pnpm install`. Only a computer without Chrome skips it: GitHub's runners ship
 * Chrome, so a missing one there fails the test instead of hiding it.
 */

const PASSWORD = 'Fake+p@ss/1!'

const launched: { browser: Browser } | { missing: string } = await chromium.launch({ channel: 'chrome' }).then(
  (browser) => ({ browser }),
  (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err)
    if (!process.env.CI && /distribution 'chrome' is not found/.test(message)) return { missing: 'Google Chrome is not installed' }
    throw err
  }
)
const browser = 'browser' in launched ? launched.browser : undefined
if ('missing' in launched) console.warn(`secret-typing.test.ts skipped: ${launched.missing}.`)

const PAGE = `<!doctype html><title>Sign in</title>
<form method="post" action="/login">
  <label>Password <input type="password" name="password"></label>
  <button>Sign in</button>
</form>`

describe.skipIf(!browser)('a secret typed by its name', () => {
  let site: Server
  let url: string
  /** The passwords the site received, decoded as a site decodes them. */
  const received: string[] = []
  const folders: string[] = []

  beforeAll(async () => {
    site = createServer((req, res) => {
      res.setHeader('content-type', 'text/html')
      if (req.method !== 'POST') return void res.end(PAGE)
      let body = ''
      req.on('data', (chunk: Buffer) => (body += chunk.toString()))
      req.on('end', () => {
        received.push(new URLSearchParams(body).get('password') ?? '')
        res.end('<!doctype html><title>Orders</title><h1>Signed in</h1>')
      })
    })
    await new Promise<void>((done) => site.listen(0, '127.0.0.1', done))
    url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
  })

  afterAll(async () => {
    await browser?.close()
    site.closeAllConnections()
    await new Promise((done) => site.close(done))
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  })

  /** Signs in as an agent does, typing `text` in the password field. What the tools answered and wrote, by step. */
  async function signIn(text: string) {
    const outputDir = mkdtempSync(join(tmpdir(), 'renshi-secret-typing-'))
    folders.push(outputDir)
    const context = await browser!.newContext()
    const server = await createConnection(
      playwrightConfig(outputDir, { TEST_PASSWORD: PASSWORD }),
      async () => context as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof createConnection>[1]>>>
    )
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'agent', version: '1' })
    await client.connect(clientSide)
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args })
      expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
      return JSON.stringify(result.content)
    }
    const ref = (snapshot: string, what: RegExp) => {
      const found = new RegExp(`${what.source}[^\\n]*?\\[ref=(\\w+)\\]`).exec(snapshot.replaceAll('\\n', '\n').replaceAll('\\"', '"'))
      if (!found) throw new Error(`No ${what.source} in the snapshot: ${snapshot}`)
      return found[1]
    }
    const opened = await call('browser_navigate', { url })
    const before = await call('browser_snapshot')
    const typed = await call('browser_type', { target: ref(before, /textbox "Password"/), element: 'Password', text })
    const filled = await call('browser_snapshot')
    const sent = await call('browser_click', { target: ref(filled, /button "Sign in"/), element: 'Sign in' })
    const after = await call('browser_snapshot')
    await client.close()
    await context.close()
    const files = readdirSync(outputDir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => readFileSync(join(f.parentPath, f.name), 'utf8'))
    return { typed, filled, after, everything: [opened, before, typed, filled, sent, after, ...files] }
  }

  it('reaches the site as its value, and the agent only ever as its name', { timeout: 60_000 }, async () => {
    const run = await signIn('TEST_PASSWORD')
    expect(received.at(-1)).toBe(PASSWORD)
    expect(run.after).toContain('Signed in')
    expect(run.typed).toContain("process.env['TEST_PASSWORD']")
    expect(run.filled).toContain('<secret>TEST_PASSWORD</secret>')
    for (const text of run.everything) expect(text).not.toContain(PASSWORD)
  })

  // Why the briefing marks a variable without a value: its name would be sent as the password.
  it('is typed as it is when no secret has that name', { timeout: 60_000 }, async () => {
    await signIn('EMPTY_PASSWORD')
    expect(received.at(-1)).toBe('EMPTY_PASSWORD')
  })
})
