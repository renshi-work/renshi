import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cspOf, devWindowHtml, directive } from './window-csp'

const html = readFileSync(resolve(__dirname, '../../renderer/index.html'), 'utf8')

describe("the window's Content-Security-Policy", () => {
  it('runs only its own files: no inline script and no blob: script, now that no app page runs in the window', () => {
    expect(directive(cspOf(html), 'script-src')).toEqual(["'self'"])
  })

  it('frames only artifacts, app pages and interactive results', () => {
    expect(directive(cspOf(html), 'frame-src')).toEqual(['renshi-artifact:', 'renshi-app:', 'renshi-result:'])
  })

  it("lets `pnpm dev` run React Refresh's inline preamble, and nothing else changes", () => {
    const dev = cspOf(devWindowHtml(html))
    expect(directive(dev, 'script-src')).toEqual(["'self'", "'unsafe-inline'"])
    expect(dev.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")).toBe(cspOf(html))
  })
})
