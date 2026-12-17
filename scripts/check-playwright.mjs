// `pnpm check:playwright`: runs the real Playwright on a tiny project through the app's own code
// (src/features/tests/main/testing/check-playwright.ts) and checks the batches. Playwright and its Chromium come from npm
// into a temporary folder, kept for the next run. RENSHI_PLAYWRIGHT_VERSION picks another version, and
// PLAYWRIGHT_BROWSERS_PATH browsers already there. Exits 1 when a step fails.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const version = process.env.RENSHI_PLAYWRIGHT_VERSION || '1.66.0'
if (!/^[\w.-]+$/.test(version)) {
  console.error(`Not a version of Playwright: ${version}`)
  process.exit(1)
}
const dir = join(tmpdir(), `renshi-check-playwright-${version}`)
// In that folder too, rather than the user's own.
process.env.PLAYWRIGHT_BROWSERS_PATH ||= join(dir, 'browsers')
// The PATH as given here, not the login shell's (`adoptUserPath`).
process.env.SHELL = '/usr/bin/false'
const { module } = await runnerImport(fileURLToPath(new URL('../src/features/tests/main/testing/check-playwright.ts', import.meta.url)), {
  configFile: false,
  logLevel: 'error'
})

try {
  await module.checkPlaywright(dir, version, (line) => console.log(`Playwright ${version}: ${line}, ok`))
  process.exit(0)
} catch (err) {
  console.error(`Playwright ${version}: FAIL\n${err instanceof Error ? err.message : err}`)
  process.exit(1)
}
