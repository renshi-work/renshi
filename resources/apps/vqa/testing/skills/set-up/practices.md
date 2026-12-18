# How this project's Playwright tests are written

The same rules for the first tests and every later one. Where the project already has tests written another way, their way
wins: follow it, and never move or rewrite what is there unless the user asks.

## Files

```
playwright.config.ts        one config; the address from a variable, no fallback; webServer only for a local address
.env.example                the names the tests read, without values
tests/
  fixtures.ts               gives the tests their page objects
  auth.setup.ts             signs in once, for every test that needs it
  pages/basket.page.ts      one page object per page, or per part of one (a header, a dialog)
  checkout/discount.spec.ts tests by feature (a folder), then by file
```

## Page objects

- A page object holds the locators and the actions of a page, never the checks of a test: `expect` is in the spec files.
- Tests get page objects from `fixtures.ts` (`test.extend`), never with `new` in a test. Every spec imports `test` and
  `expect` from `./fixtures` (or `../fixtures`), not from `@playwright/test`.
- **An action is a step with a plain name**: `test.step('Apply the code SPRING10', async () => { … }, { box: true })`.
  Renshi shows these steps to the person, as the chapters of the test's video, and names the one that failed: write them
  as a person would say them, in the words of the app's screens. `box: true` makes a failure point at the test's line,
  not inside the page object. A step that takes a value says it ("Apply the code SPRING10"), except a secret.
- A test reads as a list of steps and checks; it may also wrap its own checks in a step ("Check the total").

```ts
// tests/pages/basket.page.ts
import { test, type Locator, type Page } from '@playwright/test'

export class BasketPage {
  readonly code: Locator
  readonly total: Locator

  constructor(private readonly page: Page) {
    this.code = page.getByLabel('Discount code')
    this.total = page.getByTestId('order-total')
  }

  open() {
    return test.step('Open the basket', () => this.page.goto('/basket'), { box: true })
  }

  applyCode(code: string) {
    return test.step(`Apply the code ${code}`, async () => {
      await this.code.fill(code)
      await this.page.getByRole('button', { name: 'Apply' }).click()
    }, { box: true })
  }
}
```

```ts
// tests/fixtures.ts
import { test as base } from '@playwright/test'
import { BasketPage } from './pages/basket.page'

export const test = base.extend<{ basket: BasketPage }>({
  basket: async ({ page }, use) => use(new BasketPage(page))
})
export { expect } from '@playwright/test'
```

```ts
// tests/checkout/discount.spec.ts
import { expect, test } from '../fixtures'

test('A discount code lowers the total', async ({ basket }) => {
  await basket.open()
  await basket.applyCode('SPRING10')
  await expect(basket.total).toHaveText('€45.00')
})
```

## Locators and checks

- Locators a person would use: `getByRole` with its name, `getByLabel`, `getByText`, `getByPlaceholder`; `getByTestId` when
  nothing visible names the element. Never a CSS path, an XPath, or `nth()` to tell apart what a name could.
- Checks that wait: `await expect(locator).toBeVisible()`, `toHaveText`, `toHaveURL`, `toHaveCount`. Never
  `waitForTimeout`, never `expect(await locator.isVisible()).toBe(true)`.
- One behaviour per test, its title saying what the user gets: "A discount code lowers the total".

## Each test alone

- A test makes the data it needs (through the app's API or its screens) and does not count on another test, its order,
  or what an earlier run left. Tests run in parallel (`fullyParallel: true`).
- Sites of others (payments, maps, mail) are mocked with `page.route`, so a test never depends on them.
- `@smoke` on the few tests that matter most (`test('…', { tag: '@smoke' }, …)`): the quick check after a change.

## Accounts and addresses

- Accounts and passwords are variables, declared in Renshi for each environment (`TEST_USER_EMAIL`, `TEST_USER_PASSWORD`
  secret), read with `process.env.NAME`, never written in the code, a comment or a commit.
- The address of the site is a variable like the others: the name the project already reads, else `BASE_URL`. The config
  stops when it has no value, with a message naming it. Never a fallback to `http://localhost:…`: it would test the wrong
  site in silence.
- Signing in happens once, in `tests/auth.setup.ts` (a `setup` project the others depend on), and is saved as a state each
  test starts with. The state is per environment (Renshi gives its name in `RENSHI_ENVIRONMENT`), so two batches on two
  environments never share one: `playwright/.auth/${process.env.RENSHI_ENVIRONMENT ?? 'local'}.json`, with
  `playwright/.auth/` in `.gitignore`.

## The config

```ts
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test'

const address = process.env.BASE_URL
if (!address) throw new Error('BASE_URL has no value: give it one for this environment in Renshi (or in .env).')
const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(address)
export const signedIn = `playwright/.auth/${process.env.RENSHI_ENVIRONMENT ?? 'local'}.json`

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Renshi sets CI=1 for its runs too: retries only in a real CI.
  retries: process.env.CI && !process.env.RENSHI_WORKSPACE_PATH ? 2 : 0,
  use: { baseURL: address, trace: 'retain-on-failure', video: 'on', screenshot: 'only-on-failure' },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'], storageState: signedIn }, dependencies: ['setup'] }
  ],
  // The project's own server, only when the tests are for this computer.
  webServer: local ? { command: 'npm run dev', url: address, reuseExistingServer: !process.env.CI, stdout: 'pipe' } : undefined
})
```

- Every test is filmed (`video: 'on'`): in Renshi each step leads to its moment in the video, passed or failed. Trace and
  picture are kept on failure (Testing records a trace of every test itself).
- Retries only in a real CI: on this computer, and in Renshi (which sets `CI=1` too), a test that fails once should be
  seen failing.
- `webServer.command` is the project's own (its `dev` or `start` script), on the port of the address. `stdout: 'pipe'`
  lets Renshi show what the server printed while a test ran.
- A project without a sign-in has no `setup` project, no `storageState` and no `auth.setup.ts`.

From Playwright's own pages: Best Practices, Page object models, Fixtures, Authentication, Web server.
