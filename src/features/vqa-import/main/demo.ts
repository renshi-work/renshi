import { createCipheriv } from 'node:crypto'
import type { ImportStore, VqaImportHost } from './import'
import { oscryptKey } from './oscrypt'

/**
 * Development only (`RENSHI_FIRST_LAUNCH_DEMO=<scenario>`, never in a packaged build): the first-launch screen without
 * a vQA install. Keys, the keychain and the old app are pretend; macOS's prompt is a 2 s wait. Nothing is written.
 * `settings` keeps the real keys and only pretends vQA's keychain item is there, for Settings' "Enter again" rows (its
 * "Bring over from vQA" then reads as refused).
 */
export const DEMO_SCENARIOS = ['mac', 'mac-partial', 'mac-denied', 'mac-no-old-app', 'windows', 'linux', 'settings'] as const
type Scenario = (typeof DEMO_SCENARIOS)[number]

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const PASSWORD = 'demo-keychain-password'

/** A value as vQA's safeStorage wrote it on macOS, with `password`. */
function vqaValue(text: string, password: string) {
  const cipher = createCipheriv('aes-128-cbc', oscryptKey(password), Buffer.alloc(16, 0x20))
  return Buffer.concat([Buffer.from('v10'), cipher.update(text, 'utf8'), cipher.final()]).toString('base64')
}

function demoStore(values: Record<string, string>): ImportStore {
  const saved = new Set<string>()
  const listeners = new Set<() => void>()
  return {
    unreadable: () => Object.keys(values).filter((id) => !saved.has(id)),
    encrypted: (id) => values[id],
    set(id) {
      saved.add(id)
      listeners.forEach((l) => l())
    },
    onChange: (l) => (listeners.add(l), () => listeners.delete(l))
  }
}

export const isDemoScenario = (value: string | undefined): value is Scenario => DEMO_SCENARIOS.includes(value as Scenario)

export function demoHost(scenario: Scenario, real: VqaImportHost): VqaImportHost {
  const system = scenario.startsWith('mac') || scenario === 'settings' ? 'mac' : scenario === 'windows' ? 'windows' : 'linux'
  const other = scenario === 'mac-partial' ? 'not-vqa-password' : PASSWORD
  const stores =
    scenario === 'settings'
      ? real.stores
      : scenario === 'windows'
        ? { agents: demoStore({}), apps: demoStore({}) }
        : {
            agents: demoStore({ 'claude:api-key:apiKey': vqaValue('sk-ant-demo', PASSWORD), 'codex:api-key:apiKey': vqaValue('sk-demo', PASSWORD) }),
            apps: demoStore({ 'demo-linear:LINEAR_API_KEY': vqaValue('lin_api_demo', other) })
          }
  let shown = scenario === 'settings'
  return {
    ...real,
    system,
    eligible: true,
    stores,
    // The pretend keys all apply; `settings` keeps the real rules with the real keys.
    inUse: scenario === 'settings' ? real.inUse : { agents: () => true, apps: () => true },
    holderName: (id) => (id === 'demo-linear' ? 'Linear' : real.holderName(id)),
    shown: { read: () => shown, write: () => void (shown = true) },
    hasOldKeychainItem: async () => system === 'mac',
    async oldKeychainPassword() {
      await wait(2000)
      return scenario === 'mac-denied' || scenario === 'settings' ? null : PASSWORD
    },
    hasOldApp: () => scenario !== 'mac-no-old-app' && scenario !== 'linux' && scenario !== 'settings',
    async removeOldApp() {
      await wait(800)
      return true
    },
    track: () => {}
  }
}
