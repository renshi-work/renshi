// `pnpm check:agents [claude codex …] [--real-model]`: drives the installed agents' CLIs with the app's own runners against a mock model
// (src/features/agents/main/testing/), in a throwaway home. Each CLI is the one the app would pick, or
// RENSHI_<AGENT>_PATH. Exits 1 when a step fails, or when an agent named here is not installed.
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const AGENTS = ['claude', 'codex', 'copilot', 'deepseek']
// `--real-model`: the person's own sign-in and model, to see whether it finds the Testing app's tools by itself. It spends
// their account: never in CI.
const realModel = process.argv.includes('--real-model')
const named = process.argv.slice(2).filter((arg) => arg !== '--real-model')
const strange = named.filter((id) => !AGENTS.includes(id))
if (strange.length) {
  console.error(`Unknown agent ${strange.join(', ')}: pick among ${AGENTS.join(', ')}.`)
  process.exit(1)
}

// The runners reach Electron only to scale pictures, which no message of the check carries.
const electron = {
  name: 'no-electron',
  enforce: 'pre',
  resolveId: (id) => (id === 'electron' ? '\0electron' : undefined),
  load: (id) => (id === '\0electron' ? 'export const app = {}, clipboard = {}, nativeImage = {}' : undefined)
}
// The PATH as given here, not the login shell's (`adoptUserPath`).
process.env.SHELL = '/usr/bin/false'
const { module } = await runnerImport(fileURLToPath(new URL('../src/features/agents/main/testing/check-agent.ts', import.meta.url)), {
  configFile: false,
  logLevel: 'error',
  resolve: { noExternal: ['electron'] },
  plugins: [electron]
})

let failed = false
for (const id of named.length ? named : AGENTS) {
  const result = await module.checkAgent(id, process.env[`RENSHI_${id.toUpperCase()}_PATH`], console.log, realModel)
  if (!result) {
    console.log(`${id}: not installed, ${named.length ? 'FAIL' : 'skipped'}`)
    failed ||= named.length > 0
    continue
  }
  failed ||= !!result.step
  // For the nightly workflow's issue (.github/workflows/nightly-agents.yml).
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${id}=${JSON.stringify(result)}\n`)
}
process.exit(failed ? 1 : 0)
