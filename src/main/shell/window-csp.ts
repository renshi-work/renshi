/**
 * The window's Content-Security-Policy, a `<meta>` of `src/renderer/index.html`. Only Renshi's own code runs in the
 * window (app pages run in frames of their own, docs/adr/0007), so `script-src` is `'self'`: no inline script, no
 * `blob:` module. `pnpm dev` adds `'unsafe-inline'` for React Refresh's inline preamble (`devWindowHtml`, applied by
 * a Vite plugin in electron.vite.config.ts to the dev server's page only).
 */

const META = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/

/** The policy in the page's `<meta>`. */
export function cspOf(html: string): string {
  const found = META.exec(html)
  if (!found) throw new Error('The window page has no Content-Security-Policy meta.')
  return found[2]
}

/** One directive's sources. */
export function directive(csp: string, name: string): string[] {
  const found = csp.split(';').map((part) => part.trim().split(/\s+/)).find(([head]) => head === name)
  return found ? found.slice(1) : []
}

/** The page as the dev server serves it: React Refresh's preamble is an inline script. */
export function devWindowHtml(html: string): string {
  const csp = cspOf(html)
  const dev = csp.replace(/script-src ([^;]*)/, (all, sources: string) => (sources.includes("'unsafe-inline'") ? all : `script-src ${sources} 'unsafe-inline'`))
  return html.replace(META, (_, open: string, __: string, close: string) => `${open}${dev}${close}`)
}
