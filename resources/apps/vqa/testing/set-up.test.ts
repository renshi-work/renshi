import { spawn } from 'node:child_process'
import { readFileSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { fakeHost, fakeSession, type FakeSession } from './fixtures/session'
import { createTesting } from './testing'

/**
 * The files the set-up skill describes (`skills/set-up/practices.md`, taken from its code blocks as they are), run by
 * Testing with the real Playwright on two environments: Local, whose server the config starts, and Staging, a site on
 * another address of this computer. As `real.test.ts`: RENSHI_PLAYWRIGHT=/a/folder/node_modules.
 */
const modules = process.env.RENSHI_PLAYWRIGHT
const practices = readFileSync(join(__dirname, 'skills/set-up/practices.md'), 'utf8')
const block = (path: string) => {
  const found = [...practices.matchAll(/```ts\n\/\/ (\S+)\n([\s\S]*?)```/g)].find((m) => m[1] === path)
  if (!found) throw new Error(`practices.md has no ${path}`)
  return found[2]
}

// The shop: a sign-in, then a basket where SPRING10 takes 10%. Its address is BASE_URL, as the config's webServer gives it.
const SERVER = String.raw`
const address = new URL(process.env.BASE_URL)
const page = (body) => '<!doctype html><meta charset="utf-8"><title>Shop</title>' + body
require('http').createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  if (req.method === 'POST' && req.url === '/login') {
    let body = ''
    req.on('data', (c) => (body += c))
    return req.on('end', () => {
      if (new URLSearchParams(body).get('password') !== process.env.SHOP_PASSWORD) return res.end(page('<p role="alert">Wrong password</p>'))
      res.writeHead(303, { 'set-cookie': 'session=ok; Path=/', location: '/basket' }); res.end()
    })
  }
  if (req.url === '/login') return res.end(page('<form method="post"><label>Email <input name="email"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>'))
  if (!/session=ok/.test(req.headers.cookie || '')) { res.writeHead(303, { location: '/login' }); return res.end() }
  res.end(page('<h1>Your basket</h1><label>Discount code <input id="code"></label><button id="apply">Apply</button><p>Total <b data-testid="order-total">€50.00</b></p>' +
    '<script>document.querySelector("#apply").onclick = () => { if (document.querySelector("#code").value === "SPRING10") document.querySelector("[data-testid=order-total]").textContent = "€45.00" }</script>'))
}).listen(Number(address.port), address.hostname.replace(/^\[|\]$/g, ''))
`

// What practices.md leaves to the project: its sign-in page, the setup that uses it, and the fixtures with both pages.
const LOGIN = String.raw`
import { test, type Page } from '@playwright/test'

export class LoginPage {
  constructor(private readonly page: Page) {}

  signIn(email: string, password: string) {
    return test.step('Sign in as ' + email, async () => {
      await this.page.goto('/login')
      await this.page.getByLabel('Email').fill(email)
      await this.page.getByLabel('Password').fill(password)
      await this.page.getByRole('button', { name: 'Sign in' }).click()
    }, { box: true })
  }
}
`
const SETUP = String.raw`
import { expect, test as setup } from './fixtures'
import { signedIn } from '../playwright.config'

setup('Sign in', async ({ login, page }) => {
  await login.signIn(process.env.TEST_USER_EMAIL!, process.env.TEST_USER_PASSWORD!)
  await expect(page.getByRole('heading', { name: 'Your basket' })).toBeVisible()
  await page.context().storageState({ path: signedIn })
})
`

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
/** An address of this computer that the config does not take for a local one. */
const elsewhere = Object.values(networkInterfaces())
  .flat()
  .find((a) => a && a.family === 'IPv4' && !a.internal)?.address

const sessions: FakeSession[] = []
afterEach(async () => void (await Promise.all(sessions.splice(0).map((s) => s.dispose()))))

it.skipIf(!modules)('the files the set-up skill describes run on two environments, each signed in on its own', async () => {
  const fixtures = block('tests/fixtures.ts')
    .replace("import { BasketPage } from './pages/basket.page'", "import { BasketPage } from './pages/basket.page'\nimport { LoginPage } from './pages/login.page'")
    .replace('base.extend<{ basket: BasketPage }>({', 'base.extend<{ basket: BasketPage; login: LoginPage }>({\n  login: async ({ page }, use) => use(new LoginPage(page)),')
  const session = fakeSession({
    'package.json': '{ "name": "shop", "private": true, "scripts": { "dev": "node server.cjs" } }',
    '.gitignore': 'node_modules\nplaywright/.auth/\ntest-results/\n',
    'server.cjs': SERVER,
    'playwright.config.ts': block('playwright.config.ts'),
    'tests/fixtures.ts': fixtures,
    'tests/pages/basket.page.ts': block('tests/pages/basket.page.ts'),
    'tests/pages/login.page.ts': LOGIN,
    'tests/auth.setup.ts': SETUP,
    'tests/checkout/discount.spec.ts': block('tests/checkout/discount.spec.ts')
  })
  sessions.push(session)
  symlinkSync(modules!, join(session.folder, 'node_modules'))
  const local = `http://localhost:${await freePort()}`
  session.environments = [
    { id: 'local', name: 'Local', session: true },
    { id: 'staging', name: 'Staging' }
  ]
  const account = { TEST_USER_EMAIL: 'tess@example.com', RENSHI_WORKSPACE_PATH: session.folder }
  session.values = {
    local: { ...account, RENSHI_ENVIRONMENT: 'Local', BASE_URL: local, TEST_USER_PASSWORD: 'local-secret', SHOP_PASSWORD: 'local-secret' },
    staging: { ...account, RENSHI_ENVIRONMENT: 'Staging', BASE_URL: '', TEST_USER_PASSWORD: 'staging-secret' }
  }
  const { lists, runs, reads } = createTesting(fakeHost(session))
  const run = async (environment: string) => {
    const { number } = await runs.start(session, { environment }, 'person')
    await runs.wait(session.id, number, 60_000)
    return reads.batch(session, number)
  }

  const catalog = await lists.list(session, 'local')
  expect(catalog.tests.map((t) => [t.title, t.projects])).toEqual([
    ['Sign in', ['setup']],
    ['A discount code lowers the total', ['chromium']]
  ])
  expect(catalog.servers).toBe(true)
  const passed = await run('local')
  expect(passed).toMatchObject({ status: 'passed', counts: { passed: 2 } })
  const test = passed.results.find((r) => r.title === 'A discount code lowers the total')!
  const steps = (await reads.result(session, passed.number, test.id)).projects[0].tries[0].steps
  expect(steps.map((s) => s.title)).toEqual(['Open the basket', 'Apply the code SPRING10', 'Check the order total'])

  // Without an address the config stops, and says which variable.
  const none = await run('staging')
  expect(none).toMatchObject({ status: 'not-started', problem: { headline: expect.stringContaining('BASE_URL has no value') } })

  if (!elsewhere) return
  const staging = `http://${elsewhere}:${await freePort()}`
  session.values.staging = { ...session.values.staging, BASE_URL: staging }
  const child = spawn(process.execPath, ['-e', SERVER], { env: { ...process.env, BASE_URL: staging, SHOP_PASSWORD: 'staging-secret' }, stdio: 'ignore' })
  try {
    await new Promise((done) => setTimeout(done, 300))
    const there = await run('staging')
    expect(there).toMatchObject({ status: 'passed', environment: { name: 'Staging' }, counts: { passed: 2 } })
    // Its tests opened a site elsewhere: a change of the app's code does not make them old, a change of a test does.
    session.write({ 'server.cjs': `${SERVER}\n` })
    expect((await reads.batch(session, there.number)).changedSince).toBeUndefined()
    expect((await reads.batch(session, passed.number)).changedSince).toBe(1)
  } finally {
    child.kill()
  }
}, 120_000)
