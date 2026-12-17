/**
 * Playwright's words turned into a person's: what a locator points at, what a failure says, what a step does, what a
 * batch is called and how it went. Pure, so the server, the agent's texts and the pages say the same. The text of Playwright's messages
 * is no contract: each rule is tried on messages recorded from 1.45 to 1.66 (fixtures/messages.json), and one that no
 * rule knows shows its first line.
 */
import type { BatchRow, Counts, Failure, Problem, ResultRow } from './types'

// eslint-disable-next-line no-control-regex -- terminal colour codes start with ESC
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g
export const plain = (text: string) => text.replace(ANSI, '')

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** A headline in the middle of a sentence. Names and paths keep their case. */
export const mid = (headline: string) => headline.replace(/^(The|An?|No|Found|Expected|Nothing|Signing) /, (word) => word.toLowerCase())
const cut = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** "0.7 s", "30 s", "2 min". */
export function duration(ms: number): string {
  if (ms >= 120_000) return `${Math.round(ms / 60_000)} min`
  return ms < 10_000 && ms % 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`
}

// ---- locators ------------------------------------------------------------------------------------

interface Call {
  name: string
  args: string
}

/** A locator's calls: `getByRole('row').first()` → getByRole, first. Quotes and brackets inside the arguments are respected. */
function calls(locator: string): Call[] {
  const out: Call[] = []
  let i = 0
  while (i < locator.length) {
    const open = locator.indexOf('(', i)
    if (open < 0) break
    let depth = 0
    let quote = ''
    let end = open
    for (; end < locator.length; end++) {
      const c = locator[end]
      if (quote) {
        if (c === '\\') end++
        else if (c === quote) quote = ''
      } else if (c === "'" || c === '"' || c === '`') quote = c
      else if (c === '(' || c === '{' || c === '[') depth++
      else if ((c === ')' || c === '}' || c === ']') && --depth === 0) break
    }
    out.push({ name: locator.slice(i, open).replace(/^\./, '').trim(), args: locator.slice(open + 1, end) })
    i = end + 1
  }
  return out
}

/** The first text (or pattern) of some arguments, without its quotes. */
function text(args: string): string | undefined {
  const quoted = /^\s*(['"`])((?:\\.|(?!\1).)*)\1/s.exec(args)
  if (quoted) return quoted[2].replace(/\\(.)/g, '$1')
  const pattern = /^\s*\/((?:\\.|[^/])*)\/[a-z]*/.exec(args)
  if (!pattern) return undefined
  const source = pattern[1].replace(/^\^|\$$/g, '')
  // A pattern that is more than words (`/^\d+$/`, `/(€[\d,]+|Free)/`) says nothing to a person.
  if (/(?<!\\)[[\](){}|+*?.]|\\[dDwWsSbB]/.test(source)) return undefined
  return source.replace(/\\(.)/g, '$1')
}

const option = (args: string, name: string) => {
  const at = new RegExp(`\\b${name}:`).exec(args)
  return at ? text(args.slice(at.index + at[0].length)) : undefined
}

/** "order-total", "orderTotal" → "order total". */
const idWords = (id: string) =>
  id
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[-_.:/\s]+/g, ' ')
    .trim()
    .toLowerCase()

const ROLES: Record<string, string> = {
  textbox: 'field',
  searchbox: 'search field',
  spinbutton: 'number field',
  combobox: 'list',
  listbox: 'list',
  listitem: 'list item',
  menuitem: 'menu item',
  img: 'picture',
  image: 'picture',
  alert: 'message',
  status: 'message',
  alertdialog: 'dialog',
  navigation: 'menu',
  radio: 'choice',
  columnheader: 'column',
  rowheader: 'row'
}

interface Thing {
  /** "heading". */
  noun: string
  /** What tells it from the others: "Thank you". */
  label?: string
}

/** What a locator points at: the last call that names something; `first()`, `nth(1)` and the like say nothing to a person. */
function thing(locator: string): Thing {
  return thingOf(calls(locator), locator || undefined)
}

/** `whole`: what to call it when no call names anything (the locator as written); else what a filter says. */
function thingOf(all: Call[], whole?: string): Thing {
  let label: string | undefined
  for (let i = all.length - 1; i >= 0; i--) {
    const { name, args } = all[i]
    const first = text(args)
    switch (name) {
      case 'describe':
        if (first) return { noun: first }
        break
      case 'filter':
        // `filter({ has: getByRole('heading', { name: 'MacBook' }) })`: the name of what it holds tells it apart too.
        label ??= option(args, 'hasText') ?? (/\bhas:/.test(args) ? option(args, 'name') : undefined)
        break
      case 'getByRole':
        return { noun: ROLES[first ?? ''] ?? idWords(first ?? 'element'), label: option(args, 'name') ?? label }
      case 'getByText':
        // A text found by a pattern no one can read: the text of what holds it.
        if (!first && i > 0) return { noun: `text of the ${named(thingOf(all.slice(0, i)))}` }
        return { noun: 'text', label: first }
      case 'getByLabel':
      case 'getByPlaceholder':
        return { noun: 'field', label: first }
      case 'getByAltText':
        return { noun: 'picture', label: first }
      case 'getByTitle':
        return { noun: 'element', label: first }
      case 'getByTestId':
        return { noun: idWords(first ?? 'element'), label }
      case 'locator': {
        const id = first && /^\[data-test(?:-?id)?=["']?([^"'\]]+)["']?\]$/.exec(first)?.[1]
        return id ? { noun: idWords(id), label } : { noun: 'element', label: label ?? first }
      }
    }
  }
  return { noun: 'element', label: whole ?? label }
}

const named = ({ noun, label }: Thing) => `${noun}${label ? ` “${cut(label, 60)}”` : ''}`
/** "the heading “Thank you”", "the order total". */
export const elementName = (locator: string) => `the ${named(thing(locator))}`

function countOf(count: number, locator: string): string {
  const { noun, label } = thing(locator)
  return `${count === 0 ? 'No' : count} ${named({ noun: count === 1 || count === 0 ? noun : plural(noun), label })}`
}
const plural = (noun: string) => (/(?:s|x|ch|sh)$/.test(noun) ? `${noun}es` : /[^aeiou]y$/.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}s`)

// ---- values --------------------------------------------------------------------------------------

/** A value as Playwright prints it (`"€45.00"`, `45`, `/re/`), for the Details: without its quotes. */
export function value(raw: string): string {
  const quoted = /^"(.*)"$/s.exec(raw.trim())
  return quoted ? quoted[1].replace(/\\(["\\])/g, '$1').replace(/\\n/g, '\n') : raw.trim()
}

/** The same in a sentence: numbers and amounts as they are, words between quotes. */
function said(raw: string): string {
  const shown = cut(value(raw).replace(/\s+/g, ' ').trim())
  if (!/^\s*"/.test(raw)) return shown
  if (!shown) return 'empty'
  return /\p{L}{2,}|\s/u.test(shown) ? `“${shown}”` : shown
}

/**
 * An address without its site (Testing never shows one): its path. Whole when it is no address.
 * `other`: the one it is compared with; the same path on another site says so.
 */
function pathOf(raw: string): string {
  const address = value(raw)
  const site = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i.exec(address)?.[0]
  return site ? cut(address.slice(site.length) || '/') : cut(address)
}
/** "/basket", "The first page" for the root. */
const pageName = (address: string) => (pathOf(address) === '/' ? 'The first page' : pathOf(address))

// ---- failures ------------------------------------------------------------------------------------

/** What Playwright's message says, field by field. */
interface Facts {
  first: string
  matcher?: string
  not: boolean
  expected?: string
  found?: string
  element?: string
  waitedMs?: number
  missing: boolean
  /** More than one element for a locator that must mean one. */
  several?: number
}

function facts(message: string): Facts {
  const line = (label: string) => new RegExp(`^${label}(?: (?:string|substring|pattern|value|length|array|path|object))?: +(.*)$`, 'm').exec(message)?.[1]
  const expects = /\bexpect(?:\.\w+)?\((?:\w*)\)\.(?:(?:resolves|rejects)\.)?(not\.)?(?:(?:resolves|rejects)\.)?(\w+)/.exec(message)
  const strict = /strict mode violation: (.*) resolved to (\d+) elements/.exec(message)
  const bare = /\bexpect\.(not\.)?(to\w+): /.exec(message)
  const waited = /^Timeout: +(\d+)ms$/m.exec(message)?.[1] ?? /Timed out (\d+)ms waiting/.exec(message)?.[1] ?? /\bTimeout (\d+)ms exceeded/.exec(message)?.[1]
  return {
    first: firstLine(message),
    matcher: expects?.[2] ?? bare?.[2],
    not: !!(expects?.[1] ?? bare?.[1]),
    expected: line('Expected'),
    found: line('Received'),
    element: line('Locator') ?? strict?.[1] ?? /^\s*-? *waiting for ((?:getBy|locator|frameLocator|internal:|page\.).*)$/m.exec(message)?.[1],
    ...(waited && { waitedMs: Number(waited) }),
    missing: /element\(s\) not found/.test(message),
    ...(strict && { several: Number(strict[2]) })
  }
}

/** A message's first line with something in it, without the kind of error before it. */
export const firstLine = (message: string) =>
  cut(
    (message
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? 'It failed without a message')
      .replace(/^(?:(?:page|frame)\.evaluate\w*: |\w*Error: |Error \[\w+\]: )+/, '')
      .replace(/ \/\/ .*$/, ''),
    160
  )

/** What an action could not do to its element. */
const DONE: Record<string, string> = {
  click: 'clicked',
  dblclick: 'double-clicked',
  tap: 'tapped',
  fill: 'filled',
  type: 'filled',
  pressSequentially: 'filled',
  clear: 'emptied',
  press: 'used',
  check: 'ticked',
  setChecked: 'ticked',
  uncheck: 'unticked',
  hover: 'pointed at',
  focus: 'focused',
  selectOption: 'given its choice',
  setInputFiles: 'given its file',
  dragTo: 'dragged',
  scrollIntoViewIfNeeded: 'shown',
  innerText: 'read',
  textContent: 'read',
  inputValue: 'read',
  getAttribute: 'read',
  isChecked: 'read',
  isEnabled: 'read',
  screenshot: 'pictured'
}

/** Why a page did not open: Chromium's, Firefox's and WebKit's words. */
const NETWORK: [RegExp, string][] = [
  [/CONNECTION_REFUSED|Could not connect/i, 'the connection was refused'],
  [/NAME_NOT_RESOLVED|UNKNOWN_HOST|hostname could not be found|resolve host/i, 'the site was not found'],
  [/INTERNET_DISCONNECTED|appears to be offline|NS_ERROR_OFFLINE/i, 'this computer is offline'],
  [/CERT_|SSL|certificate/i, 'its certificate is not accepted'],
  [/TIMED_OUT|NET_TIMEOUT/i, 'the site did not answer'],
  [/CONNECTION_(?:RESET|CLOSED)|EMPTY_RESPONSE|NET_RESET/i, 'the connection was cut'],
  [/ERR_ABORTED|NS_BINDING_ABORTED/i, 'the page was left before it opened'],
  [/TOO_MANY_REDIRECTS|REDIRECT_LOOP/i, 'it keeps sending elsewhere']
]

/** Matchers on one element whose answer is a word: what to say when it is not so, and when it is and should not. */
const STATES: Record<string, [never: string, stays: string]> = {
  toBeVisible: ['never appeared', 'never went away'],
  toBeAttached: ['never appeared', 'never went away'],
  toBeHidden: ['never went away', 'never appeared'],
  toBeInViewport: ['is not on screen', 'is still on screen'],
  toBeEnabled: ['stayed disabled', 'stayed enabled'],
  toBeDisabled: ['stayed enabled', 'stayed disabled'],
  toBeEditable: ['cannot be edited', 'can still be edited'],
  toBeChecked: ['is not ticked', 'is still ticked'],
  toBeFocused: ['does not have the focus', 'still has the focus'],
  toBeEmpty: ['is not empty', 'is empty']
}

/** `expected` in a sentence: "expected €45.00", "expected to match /€45/", "expected it to contain “Checkout”". */
function wanted({ matcher, not, expected }: Facts): string {
  if (expected === undefined) return ''
  const raw = expected.replace(/^not /, '')
  const contains = matcher === 'toContainText' || matcher === 'toContainClass'
  if (/^\s*\//.test(raw)) return `, expected ${not ? 'not ' : ''}to match ${cut(raw)}`
  if (contains) return `, expected ${not ? 'no ' : ''}${said(raw)} in it`
  return `, expected ${not ? 'anything else' : said(raw)}`
}

/** The rules, tried in order. Each gives a sentence, or nothing when the message is not its kind. */
function rule(message: string): string | undefined {
  const f = facts(message)
  const el = f.element && elementName(f.element)

  if (f.several !== undefined && el) return `${cap(el)} is there ${f.several} times, expected once`

  const missingBrowser = browserProblem(message)
  if (missingBrowser) return missingBrowser.headline

  // The page did not open.
  const goto = /\b(?:page|frame)\.(?:goto|reload|goBack|goForward): (.*)/.exec(message)
  if (goto) {
    const address = /\bat ([a-z]+:\/\/\S+)/i.exec(goto[1])?.[1] ?? /navigating to "([^"]*)"/.exec(message)?.[1]
    const page = address ? pageName(address) : 'The page'
    if (/invalid url/i.test(goto[1])) return `${page} did not open: the address of the site is missing`
    const why = NETWORK.find(([pattern]) => pattern.test(goto[1]))?.[1]
    if (why) return `${page} did not open: ${why}`
    if (f.waitedMs) return `${page} did not open in ${duration(f.waitedMs)}`
    return undefined
  }
  const left = /waiting for navigation to "([^"]*)"/.exec(message)?.[1]
  if (left !== undefined) return `The address never became ${pathOf(left).replace(/^\*\*(?=\/)/, '')}`

  // An action on an element.
  const action = /\b(?:locator|page|frame|elementHandle)\.(\w+): (.*)/.exec(message)
  if (action && !f.matcher) {
    if (/(?:page|context|browser).*(?:has been|was) closed/i.test(action[2])) return 'The page was closed before the test ended'
    const done = DONE[action[1]]
    if (el && done && /Timeout|exceeded/i.test(action[2])) return `${cap(el)} could not be ${done}${f.waitedMs ? ` in ${duration(f.waitedMs)}` : ''}`
  }

  if (!f.matcher) {
    if (/^(?:Error: )?A snapshot doesn't exist/.test(message.trim())) return 'There is no reference to compare with yet: this run wrote it'
    if (/Screenshot comparison failed|pixels \(ratio/.test(message)) return 'The page does not look like its reference picture'
    return undefined
  }

  // The whole page.
  if (f.matcher === 'toHaveURL' && f.found !== undefined) {
    const found = pathOf(f.found)
    if (f.expected === undefined) return `The address is ${found}`
    if (/^\s*\//.test(f.expected) && !/^\s*"/.test(f.expected)) return `The address is ${found}${wanted(f)}`
    const expected = pathOf(f.expected.replace(/^not /, ''))
    if (f.not) return `The address is still ${found}`
    return expected === found ? 'The page is on another site than expected' : `The address is ${found}, expected ${expected}`
  }
  if (f.matcher === 'toHaveTitle' && f.found !== undefined) return `The page title is ${said(f.found)}${wanted(f)}`
  if (f.matcher === 'toHaveScreenshot') return 'The page does not look like its reference picture'
  if (f.matcher === 'toBeOK') {
    const path = /→ \w+ (\S+)/.exec(message)?.[1]
    const status = /← (\d+)/.exec(message)?.[1]
    return status && `The request ${path ? `to ${pathOf(path)} ` : ''}was answered ${status}, expected a success`
  }

  // One element, or several of them.
  if (el && f.element) {
    if (f.matcher === 'toHaveCount' && f.found !== undefined) {
      const count = Number(f.found)
      return `${countOf(count, f.element)} on the page${f.not ? ', expected another number' : `, expected ${f.expected}`}`
    }
    // Old versions say "hidden" of one that is not there: the log then never resolved it.
    if (f.matcher === 'toBeVisible' && f.found?.trim() === 'hidden' && !f.not && /resolved to/.test(message)) return `${cap(el)} stayed hidden`
    const state = STATES[f.matcher]
    if (f.missing) return f.not && state ? undefined : `${cap(el)} never appeared`
    if (f.matcher === 'toBeChecked' && /unchecked/.test(f.expected ?? '')) return `${cap(el)} is still ticked`
    if (state) return `${cap(el)} ${state[f.not ? 1 : 0]}`
    if (f.matcher === 'toMatchAriaSnapshot') return `${cap(el)} is not built as expected`
    if (f.found !== undefined) {
      switch (f.matcher) {
        case 'toHaveText':
        case 'toContainText':
          return `${cap(el)} is ${said(f.found)}${wanted(f)}`
        case 'toHaveValue':
          return `${cap(el)} holds ${said(f.found).replace(/^empty$/, 'nothing')}${wanted(f)}`
        case 'toHaveAttribute':
        case 'toHaveJSProperty':
          return `An attribute of ${el} is ${said(f.found)}${wanted(f)}`
        case 'toHaveClass':
        case 'toContainClass':
          return `The class of ${el} is ${said(f.found)}${wanted(f)}`
        case 'toHaveCSS':
          return `The style of ${el} is ${said(f.found)}${wanted(f)}`
        case 'toHaveId':
          return `The id of ${el} is ${said(f.found)}${wanted(f)}`
        case 'toHaveRole':
          return `The role of ${el} is ${said(f.found)}${wanted(f)}`
        case 'toHaveAccessibleName':
          return `The name of ${el} is ${said(f.found)}${wanted(f)}`
      }
    }
    if (/^- Expected +- \d/m.test(message)) return `${cap(el)}: the list is not the one expected`
    return undefined
  }

  // A value.
  if (f.matcher === 'toHaveLength' && f.found !== undefined) return `Found ${f.found} of them, expected ${f.expected}`
  if (f.matcher === 'toContain' && f.expected !== undefined) return f.not ? `Found ${said(f.expected.replace(/^not /, ''))}, expected without it` : `${said(f.expected)} is not in what was found`
  if (f.found !== undefined && f.expected !== undefined) {
    const than = /^([<>]=?) (.*)$/.exec(f.expected)
    if (than) return `Found ${said(f.found)}, expected ${{ '>': 'more than', '>=': 'at least', '<': 'less than', '<=': 'at most' }[than[1]]} ${than[2]}`
    return `Found ${said(f.found)}${wanted(f)}`
  }
  if (/^- Expected +- \d/m.test(message)) return 'What was found is not what was expected'
  if (/did not throw/.test(message)) return 'Nothing went wrong, expected an error'
  const bare: Record<string, string> = { toBeTruthy: 'something', toBeFalsy: 'nothing', toBeNull: 'nothing', toBeDefined: 'something', toBeUndefined: 'nothing' }
  if (f.found !== undefined && bare[f.matcher]) return `Found ${said(f.found)}, expected ${f.not ? 'the opposite' : bare[f.matcher]}`
  return undefined
}

/** An error as a step of a test, or the reporter, gives it. */
export interface RawError {
  message: string
  file?: string
  line?: number
}

/** FNV-1a: two equal failures must only get the same short name, in the pages too (no Node there). */
function shortHash(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(36)
}

/** One error in words and in parts. */
export function failureOf(error: RawError): Failure {
  const message = plain(error.message).trim()
  const f = facts(message)
  const headline = rule(message) ?? f.first
  const about = f.matcher ?? /\b\w+\.(\w+): /.exec(message)?.[1] ?? ''
  return {
    headline,
    ...(f.expected !== undefined && { expected: value(f.expected) }),
    ...(f.found !== undefined && { found: f.missing ? undefined : value(f.found) }),
    ...(f.element && { element: f.element }),
    ...(f.waitedMs !== undefined && { waitedMs: f.waitedMs }),
    message,
    ...(error.file && { file: error.file }),
    ...(error.line && { line: error.line }),
    // Same matcher, element, expected and found: the same failure. Else the same sentence.
    group: shortHash(f.matcher || f.element ? JSON.stringify([about, f.not, f.element, f.expected, f.missing ? null : f.found]) : headline)
  }
}

/**
 * The failures of one try. A test that took too long has its own sentence, with the step it was at; what that step was waiting
 * for stays in the message and the parts.
 */
export function failuresOf(errors: RawError[], step?: string): Failure[] {
  const slow = errors.findIndex((e) => /^\s*(?:Error: )?(?:Test|"\w+" hook) timeout of \d+ms exceeded/.test(plain(e.message)))
  if (slow < 0) return errors.map(failureOf)
  const said = plain(errors[slow].message)
  const ms = Number(/timeout of (\d+)ms/.exec(said)?.[1])
  const others = errors.filter((_, i) => i !== slow)
  const parts = others.length ? failureOf(others[0]) : undefined
  const what = /^\s*(?:Error: )?"(\w+)" hook/.exec(said)?.[1]
  const headline = `${what ? `The preparation (${what})` : 'The test'} took more than ${duration(ms)}${step ? `, at the step “${step}”` : ''}`
  return [
    {
      ...parts,
      headline,
      waitedMs: ms,
      message: errors.map((e) => plain(e.message).trim()).join('\n\n'),
      ...(errors[slow].file && { file: errors[slow].file, line: errors[slow].line }),
      ...(parts?.file && { file: parts.file, line: parts.line }),
      group: shortHash(`timeout ${step ?? ''} ${parts?.element ?? ''}`)
    }
  ]
}

// ---- why nothing ran -----------------------------------------------------------------------------

const BROWSERS: Record<string, string> = { chromium: 'Chromium', chromium_headless_shell: 'Chromium', firefox: 'Firefox', webkit: 'WebKit', chrome: 'Chrome', msedge: 'Edge' }

/** A browser Playwright needs and this computer does not have. */
export function browserProblem(message: string): Problem | undefined {
  const text = plain(message)
  const command = /\b(?:npx |pnpm (?:exec )?|yarn )?playwright install[^\n║"]*/.exec(text)?.[0].trim()
  if (/Host system is missing dependencies/.test(text)) {
    return { kind: 'browsers', headline: 'The browser needs more software on this computer', line: 'No test could run.', command: 'npx playwright install-deps', message: text }
  }
  const path = /Executable doesn't exist at (\S+)/.exec(text)?.[1]
  const channel = /distribution '([\w-]+)' is not found/.exec(text)?.[1]
  if (!path && !channel) return undefined
  const id = channel ?? /[\\/](chromium_headless_shell|chromium|firefox|webkit|ffmpeg)(?:_\w+)?-\d/.exec(path!)?.[1]
  const name = BROWSERS[id ?? ''] ?? (channel || 'A browser')
  const install = id === 'chromium_headless_shell' ? 'chromium' : id
  return {
    kind: 'browsers',
    headline: `${id === 'ffmpeg' ? 'The video recorder' : name} is not installed for Playwright`,
    line: id === 'ffmpeg' ? 'The config asks for videos of the tests.' : 'The tests need it to open the pages.',
    command: command && command.split(' ').length > 3 ? command : `npx playwright install${install ? ` ${install}` : ''}`,
    message: text
  }
}

/** The line of a file an error names: `…/playwright.config.ts: Unexpected token (14:5)`, `at …/playwright.config.ts:14:5`. */
export function placeIn(text: string, file: string): number | undefined {
  const at = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?::(\\d+)(?::\\d+)?|[^\\n]*\\((\\d+):\\d+\\))`).exec(text)
  return at ? Number(at[1] ?? at[2]) : undefined
}

/**
 * Why Playwright ended before any test: from the errors its reporter was told, else what it printed (a config it cannot read
 * loads no reporter). `config`: the file's path from the session's folder.
 */
export function startProblem(message: string, config: string): Problem {
  const text = plain(message).trim()
  const name = config.split(/[\\/]/).pop()!
  const none = 'The app did not start, so no test ran.'
  const browser = browserProblem(text)
  if (browser) return browser
  const used = /(\S+) is already used/.exec(text)?.[1]
  const busy = (used && /:(\d+)(?:\/|$)/.exec(used)?.[1]) ?? /EADDRINUSE[^\n]*?:(\d+)\b/.exec(text)?.[1]
  if (used || busy) return { kind: 'port', headline: busy ? `Port ${busy} is already in use` : 'Another app is already running at that address', line: none, message: text }
  if (/Process from config\.webServer was not able to start|config\.webServer.* exited/i.test(text)) {
    return { kind: 'server', headline: 'The app could not start', line: 'No test ran. The output says what its command answered.', message: text }
  }
  const slow = /Timed out waiting (\d+)ms from config\.webServer/.exec(text)?.[1]
  if (slow) return { kind: 'server', headline: `The app did not start in ${duration(Number(slow))}`, line: 'No test ran.', message: text }
  if (/No tests found/.test(text)) return { kind: 'no-tests', headline: 'Playwright found no test to run', message: text }
  const missing = /Cannot find (?:module|package) '([^']+)'/.exec(text)?.[1]
  if (missing && !/^[./]|^[A-Z]:/i.test(missing)) {
    return { kind: 'not-installed', headline: `The package ${missing} is not installed`, line: 'Install the dependencies of the project in this folder.', message: text, file: config }
  }
  // An exact place in the config: its own syntax, or what it throws.
  const line = placeIn(text, name)
  if (line || text.includes(name)) {
    const syntax = /SyntaxError|Unexpected token/.test(text)
    return {
      kind: 'config',
      headline: syntax || !line ? `${name} has an error${line ? ` on line ${line}` : ''}` : `${name} stopped on line ${line}: ${firstLine(text)}`,
      line: 'Playwright cannot list the tests until it is fixed.',
      message: text,
      file: config,
      ...(line && { at: line })
    }
  }
  return { kind: 'other', headline: firstLine(text), message: text }
}

// ---- steps ---------------------------------------------------------------------------------------

/** A step as the reporter wrote it. `subtitle` is 1.6x's, where the title no longer holds the locator. */
export interface RawStep {
  title: string
  subtitle?: string
  category: string
}

const API_VERBS: Record<string, string> = {
  click: 'Click',
  dblclick: 'Double-click',
  tap: 'Tap',
  fill: 'Fill',
  type: 'Fill',
  pressSequentially: 'Fill',
  clear: 'Empty',
  check: 'Tick',
  uncheck: 'Untick',
  setChecked: 'Tick',
  hover: 'Point at',
  focus: 'Focus',
  selectOption: 'Choose in',
  setInputFiles: 'Give a file to',
  dragTo: 'Drag',
  press: 'Press'
}
/** The titles of 1.55 and later, by their first words. */
const SAID_VERBS: [RegExp, string][] = [
  [/^Double click/i, 'Double-click'],
  [/^Click/i, 'Click'],
  [/^Tap/i, 'Tap'],
  [/^(?:Fill|Type)/i, 'Fill'],
  [/^Clear/i, 'Empty'],
  [/^Uncheck/i, 'Untick'],
  [/^Check/i, 'Tick'],
  [/^Hover/i, 'Point at'],
  [/^Focus/i, 'Focus'],
  [/^Select option/i, 'Choose in'],
  [/^Set input files/i, 'Give a file to'],
  [/^Drag/i, 'Drag'],
  [/^Press/i, 'Press']
]

/** "the button “Apply”" → "“Apply”": after a verb, what is written on it is enough. */
const target = (locator: string) => {
  const { noun, label } = thing(locator)
  return label ? `“${cut(label, 60)}”` : `the ${noun}`
}

/** A step in words: the code's own name for it, else what it does. */
export function stepTitle({ title, subtitle, category }: RawStep): string {
  if (category === 'test.step') return title
  const locator = subtitle && /^(?:getBy|locator|frameLocator|internal:)/.test(subtitle) ? subtitle : /(?:^|\s|locator\.)((?:getBy\w+|locator|frameLocator)\(.*\))/.exec(title)?.[1]
  if (category === 'expect') {
    const matcher = /\bto[A-Z]\w*/.exec(title)?.[0] ?? ''
    if (matcher === 'toHaveURL') return 'Check the address'
    if (matcher === 'toHaveTitle') return 'Check the page title'
    if (matcher === 'toHaveScreenshot') return 'Compare with the reference picture'
    if (locator) return `Check ${elementName(locator)}`
    // A message the code gives is its title.
    if (!matcher) return cut(title)
    return /^to(?:Be(?:Visible|Hidden|Attached|Enabled|Disabled|Editable|Checked|Focused|Empty|InViewport)|Have(?!Length|Property)\w+|ContainText)$/.test(matcher) ? 'Check the page' : 'Check a value'
  }
  if (category === 'hook') return /^beforeAll|^beforeEach/.test(title) || /^Before/.test(title) ? 'Prepare the test' : 'Clean up after the test'
  const went = /^page\.goto\((.*)\)$/.exec(title)?.[1] ?? /^Navigate to "(.*)"$/.exec(title)?.[1] ?? (/^Navigate$/.test(title) ? subtitle : undefined)
  if (went !== undefined) return `Go to ${pathOf(went)}`
  if (/^(?:page\.reload|Reload)/.test(title)) return 'Load the page again'
  if (/waitForTimeout|Wait for timeout/.test(title)) return 'Wait'
  // 1.45: `locator.getByRole('button', { name: 'Apply' }).click`, `locator.press(#apply, Enter)`.
  const call = /^(?:locator|page|frame)\.(?:.*\)\.)?(\w+)(?:\((.*)\))?$/.exec(title)
  const verb = (call && API_VERBS[call[1]]) ?? (locator || subtitle ? SAID_VERBS.find(([pattern]) => pattern.test(title))?.[1] : undefined)
  if (verb) {
    const key = verb === 'Press' ? (/^Press "([^"]+)"/.exec(title)?.[1] ?? call?.[2]?.split(', ').pop()) : undefined
    const css = !locator && call?.[2] ? `locator('${(key ? call[2].slice(0, -(key.length + 2)) : call[2]).replace(/'/g, "\\'")}')` : undefined
    const where = locator ?? css
    if (key) return where ? `Press ${key} in ${target(where)}` : `Press ${key}`
    return where ? `${verb} ${target(where)}` : verb
  }
  return cut(subtitle ? `${title} ${subtitle}` : title)
}

// ---- batches -------------------------------------------------------------------------------------

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth']
/** "second" for the try after the first one. */
export const ordinal = (retry: number) => ORDINALS[retry] ?? `${retry + 1}th`

const tests = (count: number) => `${count} test${count === 1 ? '' : 's'}`

/** The tests with a verdict, or that were skipped. */
export const doneOf = (c: Counts) => c.passed + c.failed + c.flaky + c.skipped

/** How it went, in the words of the lists: "2 of 3 failed", "13 passed, 1 skipped", "Waiting for batch 4". */
export function batchSummary(batch: Pick<BatchRow, 'status' | 'counts' | 'waitsFor' | 'problem'>): string {
  const { status, counts: c } = batch
  const done = doneOf(c)
  switch (status) {
    case 'waiting':
      return batch.waitsFor ? `Waiting for batch ${batch.waitsFor}` : 'Waiting'
    case 'starting':
      return 'Starting…'
    case 'running':
      return `${done} of ${c.total}`
    case 'not-started':
      return 'Could not start'
    case 'stopped':
      return done ? `Stopped after ${done} of ${c.total}` : 'Stopped'
    case 'timed-out':
      return `Out of time after ${done} of ${c.total}`
    case 'interrupted':
      return `Cut off after ${done} of ${c.total}`
    case 'failed':
      if (c.failed) return c.total === 1 ? 'Failed' : `${c.failed} of ${c.total} failed`
      return `${c.passed + c.flaky} passed, then an error`
    case 'passed': {
      if (c.total === 1 && c.passed === 1) return 'Passed'
      const parts = [c.passed + c.flaky ? `${c.passed + c.flaky} passed` : '', c.flaky ? `${c.flaky} on its second try` : '', c.skipped ? `${c.skipped} skipped` : '', c.notRun ? `${c.notRun} did not run` : '']
      return parts.filter(Boolean).join(', ') || 'Nothing ran'
    }
  }
}

/**
 * What a batch is called: all tests, the folder, file or group that holds exactly these, the test, else how many.
 * `every`: the tests of the list.
 */
export function batchName(picked: { id: string; title: string; file: string; describes: string[] }[], every: { id: string; file: string; describes: string[] }[]): string {
  if (picked.length === 1) return picked[0].title
  if (!picked.length || picked.length === every.length) return 'All tests'
  const path = (t: { file: string; describes: string[] }) => [...t.file.split('/'), ...t.describes]
  let common = path(picked[0])
  for (const test of picked) {
    const other = path(test)
    const end = common.findIndex((part, i) => part !== other[i])
    if (end >= 0) common = common.slice(0, end)
  }
  if (!common.length) return tests(picked.length)
  const inside = every.filter((t) => common.every((part, i) => path(t)[i] === part))
  if (inside.length !== picked.length) return tests(picked.length)
  // The folder every test is in says nothing.
  const root = sharedFolder(every)
  const said = common.slice(Math.min(root.length, common.length - 1))
  // A file or a group is enough by its own name.
  const file = said.findIndex((part) => /\.[cm]?[jt]sx?$/.test(part))
  return (file < 0 ? said : said.slice(said.length - 1)).join(' / ')
}

/** The folder all the tests are in ("tests"), which the screens leave out. */
export function sharedFolder(every: { file: string }[]): string[] {
  let common = every[0]?.file.split('/').slice(0, -1) ?? []
  for (const { file } of every) {
    const parts = file.split('/')
    const end = common.findIndex((part, i) => part !== parts[i])
    if (end >= 0) common = common.slice(0, end)
  }
  return common
}

/** A result's line in a batch: "In WebKit only: the heading “Thank you” never appeared". */
export function resultLine(result: Pick<ResultRow, 'verdict' | 'headline' | 'only'>): string | undefined {
  if (!result.headline) return undefined
  if (result.verdict === 'flaky') return `First try: ${mid(result.headline)}`
  return result.only?.length ? `In ${result.only.join(' and ')} only: ${mid(result.headline)}` : result.headline
}

/** Equal failures in one block, the largest first. */
export function groupFailures<T extends Pick<ResultRow, 'group' | 'headline'>>(failed: T[]): { headline: string; results: T[] }[] {
  const groups = new Map<string, T[]>()
  for (const result of failed) {
    const key = result.group ?? result.headline ?? ''
    groups.set(key, [...(groups.get(key) ?? []), result])
  }
  return [...groups.values()].map((results) => ({ headline: results[0].headline ?? 'It failed', results })).sort((a, b) => b.results.length - a.results.length)
}
