import type { Page } from 'playwright-core'

/** The two methods of a Playwright Page the bridge replaces. */
export type HookablePage = Pick<Page, 'screenshot' | 'bringToFront'>

/** What the latest agent connection to adopt a page wants of it. */
export interface PageHooks {
  /** `browser_tabs select` brings the page to the front: show that tab to the user. */
  activate(): void | Promise<void>
  /** Takes the agent's screenshot (`take`), leaving out what is drawn for the user. */
  screenshot<T>(take: () => Promise<T>): Promise<T>
}

/** The hooks of each page, shared by every Playwright MCP server built on the app's one CDP context. */
const hooks = new WeakMap<HookablePage, PageHooks>()

/**
 * Gives `page` these hooks. The Page objects are the shared context's, adopted again by each agent connection (Codex
 * makes one per turn): the methods are replaced the first time only and read the latest hooks, so nothing nests.
 */
export function hookPage(page: HookablePage, next: PageHooks) {
  const first = !hooks.has(page)
  hooks.set(page, next)
  if (!first) return
  const screenshot = page.screenshot.bind(page)
  page.bringToFront = async () => {
    await hooks.get(page)?.activate()
  }
  page.screenshot = (options) => {
    const current = hooks.get(page)
    return current ? current.screenshot(() => screenshot(options)) : screenshot(options)
  }
}
