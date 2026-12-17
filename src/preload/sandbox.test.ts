import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Rolldown } from 'vite'

const root = resolve(__dirname, '../..')

/** What the preload's build bundles in (electron.vite.config.ts `externalizeDeps.exclude`): every other package stays a `require`. */
const BUNDLED = ['@sentry/electron', 'diff']
const bundled = (id: string) => BUNDLED.some((name) => id === name || id.startsWith(`${name}/`))

describe("the preload's build", () => {
  // A sandboxed preload can require `electron` only: any other package it requires leaves `window.api` undefined. Shared
  // code the contracts import (a feature's `shared/index.ts`) must not run zod or another package at its top.
  it('requires electron alone', { timeout: 120_000 }, async () => {
    const { build } = await import('vite')
    const result = (await build({
      root,
      configFile: false,
      logLevel: 'silent',
      ssr: { noExternal: BUNDLED },
      build: {
        write: false,
        ssr: true,
        minify: false,
        lib: { entry: resolve(root, 'src/preload/index.ts'), formats: ['cjs'] },
        rolldownOptions: { external: (id) => !id.startsWith('.') && !id.startsWith('/') && !/^[A-Za-z]:/.test(id) && !id.startsWith('\0') && !bundled(id) }
      }
    })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[]
    const code = (Array.isArray(result) ? result : [result])
      .flatMap((out) => out.output)
      .filter((file) => file.type === 'chunk')
      .map((chunk) => chunk.code)
      .join('\n')
    const required = new Set([...code.matchAll(/require\(["']([^"']+)["']\)/g)].map((m) => m[1]))
    expect([...required].filter((name) => name !== 'electron' && !name.startsWith('node:'))).toEqual([])
  })
})
