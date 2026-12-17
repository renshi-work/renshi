import { describe, expect, it } from 'vitest'
import recorded from './fixtures/messages.json'
import type { BatchRow, Counts } from './types'
import { batchName, batchSummary, browserProblem, elementName, failureOf, failuresOf, groupFailures, resultLine, startProblem, stepTitle } from './words'

describe('a failure in words', () => {
  // Recorded with scripts that fail on purpose, on 1.45.3, 1.50.1, 1.55.1, 1.59.1 and 1.66.0: the text of a message is no contract.
  const sentences: Record<string, string> = {}
  for (const [name, versions] of Object.entries(recorded as unknown as Record<string, Record<string, string[]>>)) {
    const said = new Set(Object.values(versions).map((errors) => failuresOf(errors.map((message) => ({ message }))).map((f) => f.headline).join(' + ')))
    sentences[name] = [...said].join(' | ')
  }

  it('says the same for every version of Playwright', () => {
    expect(sentences).toMatchInlineSnapshot(`
      {
        "beforeAll": "seed failed",
        "click disabled": "The button “Pay” could not be clicked in 1 s",
        "click missing": "The button “Buy” could not be clicked in 1 s",
        "click strict": "The button “Go” is there 2 times, expected once",
        "closed": "The page was closed before the test ended",
        "count not": "1 order total on the page, expected another number",
        "custom message": "The order total is €50.00, expected €45.00",
        "evaluate throws": "in the page",
        "fill missing": "The field “Phone” could not be filled in 1 s",
        "filter": "The button “Remove” never appeared",
        "goto dns": "/basket did not open: the site was not found",
        "goto invalid": "/basket did not open: the address of the site is missing",
        "goto refused": "/basket did not open: the connection was refused",
        "goto timeout": "/basket did not open in 0.7 s",
        "not toBeVisible": "The heading “Your basket” never went away",
        "not toHaveText": "The order total is €50.00, expected anything else",
        "poll": "Found 3, expected 4",
        "snapshot": "There is no reference to compare with yet: this run wrote it",
        "soft two": "Found 1, expected 2 + Found 3, expected 4",
        "strict": "The button “Go” is there 2 times, expected once",
        "test timeout": "The test took more than 1.5 s",
        "thrown": "No such customer",
        "timeout idle": "The test took more than 0.8 s",
        "timeout in expect": "The test took more than 1.5 s",
        "toBe": "Found 50, expected 45",
        "toBe string": "Found a, expected b",
        "toBeAttached": "The dialog “Cookies” never appeared",
        "toBeChecked": "The checkbox “Gift wrap” is not ticked",
        "toBeCloseTo": "Found 0.1, expected 0.5",
        "toBeDisabled": "The button “Apply” stayed enabled",
        "toBeEmpty": "The field “Email” is not empty",
        "toBeEnabled": "The button “Pay” stayed disabled",
        "toBeFocused": "The field “Email” does not have the focus",
        "toBeGreaterThan": "Found 1, expected more than 3",
        "toBeHidden": "The heading “Your basket” never went away",
        "toBeNull": "Found 1, expected nothing",
        "toBeOK": "The request to /api/discounts/x was answered 404, expected a success",
        "toBeTruthy": "Found undefined, expected something",
        "toBeVisible": "The heading “Thank you” never appeared",
        "toBeVisible css": "The element “.thanks > h1” never appeared",
        "toBeVisible hidden": "The gift note stayed hidden",
        "toBeVisible text": "The text “Free delivery” never appeared",
        "toContain": "3 is not in what was found",
        "toContainText": "The heading “Your basket” is “Your basket”, expected “Checkout” in it",
        "toEqual": "What was found is not what was expected",
        "toHaveAttribute": "An attribute of the field “Email” is empty, expected “email”",
        "toHaveCSS": "The style of the order total is “rgb(0, 0, 0)”, expected “rgb(1, 2, 3)”",
        "toHaveClass": "The class of the order total is empty, expected “big”",
        "toHaveCount": "12 elements “.product-card” on the page, expected 3",
        "toHaveCount zero": "No dialog on the page, expected 1",
        "toHaveLength": "Found 2 of them, expected 3",
        "toHaveScreenshot missing": "There is no reference to compare with yet: this run wrote it",
        "toHaveText": "The order total is €50.00, expected €45.00",
        "toHaveText array": "The heading: the list is not the one expected",
        "toHaveText missing": "The nope never appeared",
        "toHaveText regex": "The order total is €50.00, expected to match /€45/",
        "toHaveTitle": "The page title is “Acme shop”, expected “Other shop”",
        "toHaveURL": "The address is /login, expected /account",
        "toHaveURL regex": "The address is /login, expected to match /account/",
        "toHaveValue": "The field “Email” holds a@b.c, expected x@y.z",
        "toMatchAriaSnapshot": "The heading is not built as expected",
        "toMatchObject": "What was found is not what was expected",
        "toPass": "Found 1, expected 2",
        "toThrow": "Nothing went wrong, expected an error",
        "waitForResponse": "page.waitForResponse: Timeout 700ms exceeded while waiting for event "response"",
        "waitForURL": "The address never became /account",
      }
    `)
  })

  it('never shows the address of the site', () => {
    expect(Object.values(sentences).join('\n')).not.toMatch(/localhost|https?:/)
  })

  it('is taken apart', () => {
    for (const [version, [message]] of Object.entries(recorded.toHaveText)) {
      expect(failureOf({ message, file: 'a.spec.ts', line: 3 }), version).toMatchObject({ expected: '€45.00', found: '€50.00', element: "getByTestId('order-total')", waitedMs: 1000, file: 'a.spec.ts', line: 3 })
    }
  })

  it('shows the first line of a message no rule knows', () => {
    expect(failureOf({ message: '\u001b[31mError: No such customer\u001b[39m\n    at pay.ts:3' }).headline).toBe('No such customer')
    expect(failureOf({ message: '' }).headline).toBe('It failed without a message')
  })

  it('names the step a test that took too long was at', () => {
    const [failure, ...more] = failuresOf([{ message: 'Test timeout of 30000ms exceeded.' }, { message: "Error: locator.click: Test timeout of 30000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Pay' })", file: 'pay.spec.ts', line: 9 }], 'Pay')
    expect(failure).toMatchObject({ headline: 'The test took more than 30 s, at the step “Pay”', element: "getByRole('button', { name: 'Pay' })", file: 'pay.spec.ts', line: 9 })
    expect(more).toEqual([])
  })

  it('puts equal failures together, the largest block first', () => {
    const of = (found: string) => failureOf({ message: `Error: expect(locator).toHaveText(expected) failed\n\nLocator: getByTestId('order-total')\nExpected: "€45.00"\nReceived: "${found}"` })
    const rows = [of('€1.00'), of('€50.00'), of('€50.00')]
    expect(groupFailures(rows).map((g) => [g.headline, g.results.length])).toEqual([
      ['The order total is €50.00, expected €45.00', 2],
      ['The order total is €1.00, expected €45.00', 1]
    ])
  })
})

it.each([
  ["getByRole('heading', { name: 'Thank you' })", 'the heading “Thank you”'],
  ["getByRole('heading', { name: /thank you/i })", 'the heading “thank you”'],
  ["getByRole('row').filter({ hasText: 'Blue (L)' }).getByRole('button').first()", 'the button'],
  ["getByRole('row').filter({ hasText: 'Blue (L)' }).nth(1)", 'the row “Blue (L)”'],
  ["getByTestId('order-total')", 'the order total'],
  ["locator('[data-testid=\"orderTotal\"]')", 'the order total'],
  ["getByLabel('E-mail')", 'the field “E-mail”'],
  ["getByText('Free delivery')", 'the text “Free delivery”'],
  // A pattern no one can read: what holds the text names it.
  ["getByRole('listitem').filter({ has: getByRole('heading', { name: 'MacBook Pro' }) }).getByText(/^\\d+$/)", 'the text of the list item “MacBook Pro”'],
  ["locator('div').filter({ hasText: /^Subtotal/ }).getByText(/^(€[\\d,]+\\.\\d{2}|Free)$/)", 'the text of the element “Subtotal”'],
  ['getByText(/^\\d+$/)', 'the text'],
  ["getByAltText('Blue shirt')", 'the picture “Blue shirt”'],
  ["locator('.thanks > h1')", 'the element “.thanks > h1”'],
  ["locator('#frame').contentFrame().getByRole('textbox', { name: 'It\\'s mine' })", 'the field “It\'s mine”']
])('%s is %s', (locator, name) => expect(elementName(locator)).toBe(name))

describe('a step in words', () => {
  it.each([
    // 1.45 and 1.50
    [{ title: 'page.goto(/basket)', category: 'pw:api' }, 'Go to /basket'],
    [{ title: "locator.getByLabel('Discount code').fill", category: 'pw:api' }, 'Fill “Discount code”'],
    [{ title: 'locator.press(#apply, Enter)', category: 'pw:api' }, 'Press Enter in “#apply”'],
    [{ title: "locator.getByRole('button', { name: 'Apply' }).click", category: 'pw:api' }, 'Click “Apply”'],
    [{ title: 'expect.toHaveText', category: 'expect' }, 'Check the page'],
    // 1.55 and 1.59
    [{ title: 'Navigate to "http://localhost:3000/basket?x=1"', category: 'pw:api' }, 'Go to /basket?x=1'],
    [{ title: "Fill getByLabel('Discount code')", category: 'pw:api' }, 'Fill “Discount code”'],
    [{ title: "Press \"Enter\" locator('#apply')", category: 'pw:api' }, 'Press Enter in “#apply”'],
    [{ title: "Expect \"toHaveText\" getByTestId('order-total')", category: 'expect' }, 'Check the order total'],
    // 1.66
    [{ title: 'Navigate', subtitle: '/basket', category: 'pw:api' }, 'Go to /basket'],
    [{ title: 'Click', subtitle: "getByRole('button', { name: 'Apply' })", category: 'pw:api' }, 'Click “Apply”'],
    [{ title: 'Expect "toHaveURL"', category: 'expect' }, 'Check the address'],
    [{ title: 'Expect "toBe"', category: 'expect' }, 'Check a value'],
    // The code's own names win.
    [{ title: 'Open the basket', category: 'test.step' }, 'Open the basket'],
    [{ title: 'The discount is applied', category: 'expect' }, 'The discount is applied'],
    [{ title: 'Something new', category: 'pw:api' }, 'Something new']
  ])('%o', (step, words) => expect(stepTitle(step)).toBe(words))
})

describe('why nothing ran', () => {
  const config = 'web/playwright.config.ts'
  it.each([
    ['Error: http://localhost:3000 is already used, make sure that nothing is running on the port/url or set reuseExistingServer:true in config.webServer.', { kind: 'port', headline: 'Port 3000 is already in use' }],
    ['Error: listen EADDRINUSE: address already in use :::3000\nError: Process from config.webServer was not able to start. Exit code: 1', { kind: 'port', headline: 'Port 3000 is already in use' }],
    ['Error: Process from config.webServer was not able to start. Exit code: 3', { kind: 'server', headline: 'The app could not start' }],
    ['Error: Timed out waiting 60000ms from config.webServer.', { kind: 'server', headline: 'The app did not start in 60 s' }],
    ['Error: No tests found', { kind: 'no-tests', headline: 'Playwright found no test to run' }],
    ["Error: Cannot find module '@playwright/test'\nRequire stack:\n- /p/web/playwright.config.ts", { kind: 'not-installed', headline: 'The package @playwright/test is not installed' }],
    ['SyntaxError: /p/web/playwright.config.ts: Unexpected token, expected "," (14:5)', { kind: 'config', headline: 'playwright.config.ts has an error on line 14', file: config, at: 14 }],
    ['Error: BASE_URL has no value\n    at Object.<anonymous> (/p/web/playwright.config.ts:4:21)', { kind: 'config', headline: 'playwright.config.ts stopped on line 4: BASE_URL has no value', at: 4 }],
    ['Something else', { kind: 'other', headline: 'Something else' }]
  ])('%s', (message, problem) => expect(startProblem(message, config)).toMatchObject(problem))

  it('gives the command that installs a browser', () => {
    const missing = (path: string) => browserProblem(`Error: browserType.launch: Executable doesn't exist at /h/ms-playwright/${path}\n║     npx playwright install      ║`)
    expect(missing('chromium_headless_shell-1259/chrome')).toMatchObject({ headline: 'Chromium is not installed for Playwright', command: 'npx playwright install chromium' })
    expect(missing('webkit-2100/pw_run.sh')).toMatchObject({ headline: 'WebKit is not installed for Playwright', command: 'npx playwright install webkit' })
    expect(missing('ffmpeg-1009/ffmpeg-mac')).toMatchObject({ headline: 'The video recorder is not installed for Playwright', command: 'npx playwright install ffmpeg' })
    expect(browserProblem("Error: Chromium distribution 'msedge' is not found at /Applications/Microsoft Edge.app")).toMatchObject({ headline: 'Edge is not installed for Playwright', command: 'npx playwright install msedge' })
  })
})

describe('a batch', () => {
  const counts = (c: Partial<Counts>): Counts => ({ total: 14, passed: 0, failed: 0, flaky: 0, skipped: 0, notRun: 0, ...c })
  it.each<[BatchRow['status'], Partial<Counts>, string]>([
    ['starting', {}, 'Starting…'],
    ['running', { passed: 8, failed: 1 }, '9 of 14'],
    ['failed', { total: 3, failed: 2, passed: 1 }, '2 of 3 failed'],
    ['passed', { passed: 13, skipped: 1 }, '13 passed, 1 skipped'],
    ['passed', { passed: 12, flaky: 1, skipped: 1 }, '13 passed, 1 on its second try, 1 skipped'],
    ['passed', { total: 1, passed: 1 }, 'Passed'],
    ['failed', { total: 1, failed: 1 }, 'Failed'],
    ['stopped', { passed: 6, skipped: 1, notRun: 7 }, 'Stopped after 7 of 14'],
    ['timed-out', { passed: 7, notRun: 7 }, 'Out of time after 7 of 14'],
    ['interrupted', { passed: 7, notRun: 7 }, 'Cut off after 7 of 14'],
    ['not-started', { notRun: 14 }, 'Could not start']
  ])('%s %o', (status, c, words) => expect(batchSummary({ status, counts: counts(c) })).toBe(words))

  it('says what it waits for', () => expect(batchSummary({ status: 'waiting', counts: counts({}), waitsFor: 4 })).toBe('Waiting for batch 4'))

  it('is named after what it holds', () => {
    const test = (file: string, title: string, ...describes: string[]) => ({ id: title, title, file, describes })
    const every = [
      test('tests/checkout/payment/card.spec.ts', 'Pays'),
      test('tests/checkout/payment/discount.spec.ts', 'Applies', 'In the basket'),
      test('tests/checkout/payment/discount.spec.ts', 'Refuses', 'In the basket'),
      test('tests/checkout/delivery.spec.ts', 'Picks'),
      test('tests/search.spec.ts', 'Finds'),
      test('tests/search.spec.ts', 'Sorts')
    ]
    const name = (...places: number[]) => batchName(places.map((i) => every[i]), every)
    expect(name(0, 1, 2, 3, 4, 5)).toBe('All tests')
    expect(name(0, 1, 2)).toBe('checkout / payment')
    expect(name(0, 1, 2, 3)).toBe('checkout')
    expect(name(4, 5)).toBe('search.spec.ts')
    expect(name(1, 2)).toBe('In the basket')
    expect(name(3)).toBe('Picks')
    expect(name(0, 1)).toBe('2 tests')
    expect(name(0, 4)).toBe('2 tests')
  })

  it('gives each result its line', () => {
    const headline = 'The heading “Thank you” never appeared'
    expect(resultLine({ verdict: 'failed', headline, only: ['WebKit'] })).toBe('In WebKit only: the heading “Thank you” never appeared')
    expect(resultLine({ verdict: 'flaky', headline })).toBe('First try: the heading “Thank you” never appeared')
    expect(resultLine({ verdict: 'passed' })).toBeUndefined()
  })
})
