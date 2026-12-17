import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The test frameworks a project may use instead of Playwright, as their packages are called. */
const OTHERS: [string, string][] = [
  ['vitest', 'Vitest'],
  ['cypress', 'Cypress'],
  ['jest', 'Jest'],
  ['@wdio/cli', 'WebdriverIO'],
  ['nightwatch', 'Nightwatch'],
  ['puppeteer', 'Puppeteer'],
  ['mocha', 'Mocha']
]

/** Another framework the project's package.json names, when it names no Playwright: "This project uses Vitest". */
export function otherFramework(packageJson: string | undefined): string | undefined {
  if (!packageJson) return undefined
  let named: Record<string, unknown>
  try {
    const parsed = JSON.parse(packageJson) as Record<string, Record<string, unknown> | undefined>
    named = { ...parsed.dependencies, ...parsed.devDependencies }
  } catch {
    return undefined
  }
  if ('@playwright/test' in named || 'playwright' in named) return undefined
  return OTHERS.find(([name]) => name in named)?.[1]
}

export function frameworkOf(folder: string): string | undefined {
  try {
    return otherFramework(readFileSync(join(folder, 'package.json'), 'utf8'))
  } catch {
    return undefined
  }
}
