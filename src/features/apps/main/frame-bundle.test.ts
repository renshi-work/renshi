import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Rolldown } from 'vite'
import { FRAME_SUBSTITUTES, frameViteConfig } from './frame-bundle'

const root = resolve(__dirname, '../../../..')

/** `window.api` in code (the build keeps comments, which may name it). */
const readsApi = (code: string) =>
  code
    .split('\n')
    .filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line))
    .some((line) => /(^|[^\w$.'"`])window\s*\.\s*api\b/.test(line))

describe("the frame's build (an app's page in its own frame)", () => {
  it('holds no window.api: the kit gets the frame stand-ins of the modules that read it', { timeout: 120_000 }, async () => {
    const { build } = await import('vite')
    const result = (await build(await frameViteConfig({ root, command: 'build', write: false, target: 'esnext' }))) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[]
    const chunks = (Array.isArray(result) ? result : [result]).flatMap((out) => out.output).filter((file) => file.type === 'chunk')
    const modules = new Set(chunks.flatMap((chunk) => chunk.moduleIds).map((id) => id.replace(/[?#].*$/, '')))

    // The app's page itself and the kit are in it.
    expect(modules).toContain(resolve(root, 'src/features/apps/frame/runtime/page.tsx'))
    expect(modules).toContain(resolve(root, 'src/features/apps/frame/kit/app-kit.ts'))
    // Every window module that reads window.api is swapped out, no client of any feature is in.
    for (const [from, to] of Object.entries(FRAME_SUBSTITUTES)) {
      expect(modules, from).not.toContain(resolve(root, from))
      expect(modules, to).toContain(resolve(root, to))
    }
    expect([...modules].filter((id) => /\/renderer\/client\.ts$|\/src\/preload\//.test(id))).toEqual([])
    expect(chunks.filter((chunk) => readsApi(chunk.code)).map((chunk) => chunk.fileName)).toEqual([])
  })
})
