/** A small shop and its tests, for `real.test.ts`: what real Playwright says of every way a batch can go. */
const server = String.raw`
const port = Number(process.env.PORT)
const page = (body) => '<!doctype html><meta charset="utf-8"><title>Acme shop</title>' + body
require('http').createServer((req, res) => {
  console.log(req.method + ' ' + req.url)
  if (req.url.startsWith('/api/')) { res.writeHead(404); return res.end('{}') }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  if (req.url === '/login') return res.end(page('<label>Password <input type="password"></label><button>Sign in</button>'))
  res.end(page('<h1>Your basket</h1><label>Discount code <input></label><button id="apply">Apply</button>' +
    '<p>Total <b data-testid="order-total">€50.00</b></p>' +
    '<script>document.querySelector("#apply").onclick = async () => { await fetch("/api/discounts/" + document.querySelector("input").value); console.error("Discount code not found") }</script>'))
}).listen(port)
`

const config = String.raw`
import { defineConfig } from '@playwright/test'
const address = process.env.BASE_URL
if (!address) throw new Error('BASE_URL has no value')
const local = /localhost/.test(address)
export default defineConfig({
  testDir: 'tests', fullyParallel: true, workers: 2, timeout: 8000, expect: { timeout: 700 },
  use: { baseURL: address, screenshot: 'only-on-failure', video: 'retain-on-failure', launchOptions: process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {} },
  webServer: local ? { command: 'node server.cjs', url: address, env: { PORT: new URL(address).port }, stdout: 'pipe', reuseExistingServer: !process.env.CI } : undefined
})
`

const basket = String.raw`
import { test, expect } from '@playwright/test'

test.describe('In the basket', () => {
  test('Applies a discount code', async ({ page }) => {
    console.log('using SPRING10')
    await test.step('Open the basket', async () => {
      await page.goto('/basket')
    })
    await test.step('Apply the code SPRING10', async () => {
      await page.getByLabel('Discount code').fill('SPRING10')
      await page.getByRole('button', { name: 'Apply' }).click()
      await page.waitForTimeout(600)
    })
    await test.step('Check the total', async () => {
      await expect(page.getByTestId('order-total')).toHaveText('€45.00')
    })
  })

  test('Shows the total', async ({ page }) => {
    await page.goto('/basket')
    await expect(page.getByTestId('order-total')).toHaveText('€50.00')
  })
})

test('Picks a collection point @later', async () => {
  test.skip(true, 'not built yet')
})
`

const login = String.raw`
import { test, expect } from '@playwright/test'

test('Keeps the discount after signing in', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Password').fill(process.env.SHOP_PASSWORD)
  await page.goto('/basket')
  await expect(page.getByTestId('order-total')).toHaveText('€45.00')
})

test('Passes the second time', async ({ page }, info) => {
  test.info().annotations.push({ type: 'note', description: 'flaky on purpose' })
  await page.goto('/basket')
  await expect(page.getByRole('heading', { name: info.retry ? 'Your basket' : 'Thank you' })).toBeVisible()
})
test.describe.configure({ retries: 1 })
`

const slow = String.raw`
import { test } from '@playwright/test'
for (const n of [1, 2, 3, 4]) test('Waits ' + n, async ({ page }) => {
  await page.goto('/basket')
  await page.waitForTimeout(n === 1 ? 100 : 6000)
})
`

export const shop = { 'server.cjs': server, 'playwright.config.ts': config, 'tests/checkout/basket.spec.ts': basket, 'tests/login.spec.ts': login, 'tests/slow.spec.ts': slow }
