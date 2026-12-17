import { describe, expect, it } from 'vitest'
import { projectConfigs } from './configs'

describe('projectConfigs', () => {
  const tests = (...configs: string[]) => ({ framework: 'playwright' as const, configs })

  it("offers the project folder's configs and its sessions' own, each once, shallowest first", () => {
    const deep = 'envs/dev/app/tests/e2e/playwright.config.ts'
    expect(projectConfigs(tests('e2e/playwright.config.ts'), [{ tests: tests(deep, 'e2e/playwright.config.ts') }, {}])).toEqual(['e2e/playwright.config.ts', deep])
  })

  it('offers a session-only config when the project folder has none', () => {
    expect(projectConfigs(undefined, [{ tests: tests('a/playwright.config.ts', 'playwright.config.ts') }])).toEqual(['playwright.config.ts', 'a/playwright.config.ts'])
    expect(projectConfigs(undefined, [])).toEqual([])
  })
})
