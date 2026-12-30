import { readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, relative, resolve, sep } from 'node:path'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { createConnection } from '@playwright/mcp'
import { containedPath } from '../../../main/platform'
import { SECRET_URL_PARAMS } from '../../../shared/core/url-secrets'

/**
 * The Playwright MCP tools the agent may call, each one reviewed. A Playwright MCP upgrade adds nothing the agent can
 * call until its new tools are reviewed and added here (or to `REVIEWED_OFF`); `browser-tools.test.ts` fails until
 * then. Anything else, a page's `webmcp_*` tools included, is refused before it reaches a browser.
 */
export const BROWSER_TOOLS: ReadonlySet<string> = new Set([
  'browser_click',
  'browser_close',
  'browser_console_messages',
  'browser_drag',
  'browser_drop',
  'browser_emulate_media',
  'browser_evaluate',
  'browser_file_upload',
  'browser_fill_form',
  'browser_find',
  'browser_generate_locator',
  'browser_handle_dialog',
  'browser_hover',
  'browser_navigate',
  'browser_navigate_back',
  'browser_network_request',
  'browser_network_requests',
  'browser_network_state_set',
  'browser_press_key',
  'browser_resize',
  'browser_route',
  'browser_route_list',
  'browser_select_option',
  'browser_snapshot',
  'browser_tabs',
  'browser_take_screenshot',
  'browser_type',
  'browser_unroute',
  'browser_verify_element_visible',
  'browser_verify_list_visible',
  'browser_verify_text_visible',
  'browser_verify_value',
  'browser_wait_for'
])

/** Tools Playwright MCP offers that were reviewed and left off, with why. */
export const REVIEWED_OFF: Readonly<Record<string, string>> = {
  browser_run_code_unsafe: 'runs code in Renshi itself'
}

/** Renshi's own tool on the same server, which pastes files into a page (`paste-files.ts`): not Playwright's. */
export const PASTE_FILES = 'browser_paste_files'

/** The agent's list: only the reviewed tools. */
export function reviewedTools(tools: Tool[]): Tool[] {
  return tools.filter((tool) => BROWSER_TOOLS.has(tool.name))
}

/** The answer to a call of a tool that is not reviewed, or null when the call may go on to the browser. */
export function browserToolRefusal(name: string): CallToolResult | null {
  if (BROWSER_TOOLS.has(name) || name === PASTE_FILES) return null
  return { content: [{ type: 'text', text: `${name} is not available in Renshi's browser.` }], isError: true }
}

/**
 * The reviewed tools that save a file the agent names, and the argument naming it. Playwright MCP lets such a name go
 * anywhere in the session's folder; the bridge keeps it in the output folder (`browserCallArgs`). Files the agent gives
 * a page are inputs (`INPUT_FILE_PARAMS`).
 */
export const OUTPUT_FILE_PARAMS: Readonly<Record<string, string>> = {
  browser_console_messages: 'filename',
  browser_evaluate: 'filename',
  browser_find: 'filename',
  browser_network_request: 'filename',
  browser_network_requests: 'filename',
  browser_snapshot: 'filename',
  browser_take_screenshot: 'filename'
}

/**
 * The tools that give a page files the agent names, and the argument naming (`browser_route`'s response body) or listing
 * them: each must be in the session's folder or the output folder, as Playwright MCP's own check wants, but refused here
 * with what to do instead (`browserCallArgs`). A route's file is read once, then sent inline (`routeBodyArgs`).
 */
export const INPUT_FILE_PARAMS: Readonly<Record<string, string>> = {
  browser_drop: 'paths',
  browser_file_upload: 'paths',
  browser_paste_files: 'paths',
  browser_route: 'bodyFile'
}

/**
 * A file the agent gives a page, as an absolute path (a relative one is in `workspace`), or undefined when it is
 * outside both `workspace` and `outputDir`, links resolved.
 */
export function inputFilePath(path: string, workspace: string, outputDir: string): string | undefined {
  const absolute = resolve(workspace, path)
  return containedPath(workspace, absolute, { real: true }) ?? containedPath(outputDir, absolute, { real: true })
}

/** At most this many bytes in a mocked response read from a file. */
export const MAX_ROUTE_BODY_BYTES = 10 * 1024 * 1024

const ROUTE_BODY_TYPES: Readonly<Record<string, string>> = {
  '.json': 'application/json',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.csv': 'text/csv',
  '.md': 'text/markdown',
  '.txt': 'text/plain'
}

const refused = (text: string): { refusal: CallToolResult } => ({ refusal: { content: [{ type: 'text', text }], isError: true } })

/**
 * A `browser_route` with a `bodyFile` (`path`, already inside `workspace` or `outputDir`) as it goes on: the file read
 * now and sent as `body`, its Content-Type from its extension unless the agent gave one. Playwright would read the path
 * again on each request, so a file swapped for a link afterwards would reach the page; read once, the route serves only
 * what was checked. Refused when it is no file, too big or not UTF-8 text (`body` is a string).
 */
function routeBodyArgs(rest: Record<string, unknown>, given: string, path: string): { args: Record<string, unknown> } | { refusal: CallToolResult } {
  if (rest.body !== undefined) return refused('Options "body" and "bodyFile" are mutually exclusive')
  let text: string
  try {
    const real = realpathSync.native(path)
    const stat = statSync(real)
    if (!stat.isFile()) return refused(`${given} is not a file.`)
    if (stat.size > MAX_ROUTE_BODY_BYTES) return refused(`${given} is over ${MAX_ROUTE_BODY_BYTES / 1024 / 1024} MB: mock a smaller response.`)
    text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(real))
  } catch (err) {
    if (err instanceof TypeError) return refused(`${given} is not text: a mocked response from a file must be text (JSON, HTML, …).`)
    return refused(`${given} is not a file.`)
  }
  const { bodyFile, ...route } = rest
  void bodyFile
  const contentType = rest.contentType ?? ROUTE_BODY_TYPES[extname(path).toLowerCase()]
  return { args: { ...route, body: text, ...(contentType === undefined ? {} : { contentType }) } }
}

/** What a browser file may be: images, PDFs, videos, data and text. Nothing a code loader (a test runner, Node) picks up. */
const OUTPUT_EXTENSIONS: ReadonlySet<string> = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.webm', '.json', '.txt', '.log', '.md', '.yml', '.yaml', '.csv'])

/**
 * A reviewed tool's arguments as they go on to the browser, or the answer refusing the call. `_meta` is dropped (its
 * `cwd` would move where file names resolve), and a file name the agent gives is made a path inside `outputDir` with a
 * safe extension (`OUTPUT_EXTENSIONS`) and no hidden folder or file (`.claude/…`), links resolved. Without a name,
 * Playwright MCP names the file in `outputDir` itself. Files given to a page are made absolute; one outside `workspace`
 * and `outputDir` is refused with the way out (copy it into `outputDir`). A route's file is sent inline (`routeBodyArgs`).
 */
export function browserCallArgs(
  name: string,
  args: Record<string, unknown>,
  outputDir: string,
  workspace: string
): { args: Record<string, unknown> } | { refusal: CallToolResult } {
  const { _meta, ...rest } = args
  void _meta
  const input = INPUT_FILE_PARAMS[name]
  const given = input ? rest[input] : undefined
  if (Array.isArray(given) || typeof given === 'string') {
    const checked: unknown[] = []
    for (const path of Array.isArray(given) ? given : [given]) {
      if (typeof path !== 'string') {
        checked.push(path)
        continue
      }
      const inside = inputFilePath(path, workspace, outputDir)
      if (!inside) return refused(`${path} is outside the session's folder: copy it into ${outputDir} first, then give that path.`)
      checked.push(inside)
    }
    if (name === 'browser_route' && typeof given === 'string') return routeBodyArgs(rest, given, checked[0] as string)
    return { args: { ...rest, [input]: Array.isArray(given) ? checked : checked[0] } }
  }
  const param = OUTPUT_FILE_PARAMS[name]
  const filename = param ? rest[param] : undefined
  if (typeof filename !== 'string') return { args: rest }
  const path = OUTPUT_EXTENSIONS.has(extname(filename).toLowerCase()) ? containedPath(outputDir, filename, { real: true }) : undefined
  if (!path || relative(outputDir, path).split(sep).some((part) => part.startsWith('.'))) {
    const text = `Browser files are saved in ${outputDir}: give a file name there (.png, .json, .md, …). Copy one elsewhere with your own file tools.`
    return { refusal: { content: [{ type: 'text', text }], isError: true } }
  }
  return { args: { ...rest, [param]: path } }
}

/** Whether a call (its arguments as `browserCallArgs` gave them) saves a file the agent named: then a change the agent made. */
export function savesNamedFile(name: string, args: Record<string, unknown>): boolean {
  const param = OUTPUT_FILE_PARAMS[name]
  return !!param && typeof args[param] === 'string'
}

/** Playwright MCP's config for one of the bridge's servers. */
export function playwrightConfig(outputDir: string, secrets: Record<string, string>): Parameters<typeof createConnection>[0] {
  return {
    // core tools plus assertions/locator generation and request inspection/mocking
    capabilities: ['testing', 'network'],
    // No tools a page offers (WebMCP): never called, never described in snapshots.
    webmcp: false,
    outputDir,
    filePaths: 'absolute',
    secrets,
    // Tokens minted at run time (an OAuth callback's, a signed URL's) are no variable: masked by name in its results.
    redactUrlParams: [...SECRET_URL_PARAMS]
  }
}
