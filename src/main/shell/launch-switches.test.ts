import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEBUGGING_SWITCHES, SANDBOX_SWITCHES, scrubSwitches, WEAKENING_SWITCHES } from './launch-switches'

const all = (name: string) => [...DEBUGGING_SWITCHES, ...WEAKENING_SWITCHES, ...SANDBOX_SWITCHES].includes(name)
const only = (...names: string[]) => (name: string) => names.includes(name)

describe('switches that weaken Renshi, on the command line', () => {
  it('debugging ones are removed from a packaged build, whichever were given', () => {
    expect(scrubSwitches(true, only(...DEBUGGING_SWITCHES), false)).toEqual(['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address', 'remote-allow-origins'])
    expect(scrubSwitches(true, (name) => name === 'remote-debugging-pipe', false)).toEqual(['remote-debugging-pipe'])
    expect(scrubSwitches(true, () => false, false)).toEqual([])
  })

  it('so are the ones that open its pages and requests: web security, proxies, certificates, TLS keys, the network log', () => {
    const given = ['disable-web-security', 'proxy-server', 'proxy-pac-url', 'ignore-certificate-errors', 'ignore-certificate-errors-spki-list', 'host-resolver-rules', 'ssl-key-log-file', 'log-net-log']
    expect(scrubSwitches(true, only(...given), false).sort()).toEqual([...given].sort())
    for (const keep of ['opened-at-login', 'lang', 'force-device-scale-factor', 'enable-logging']) expect(scrubSwitches(true, only(keep), false)).toEqual([])
  })

  it("and the sandbox's, but on Linux, where the AppImage passes --no-sandbox when the kernel has no user namespaces", () => {
    expect(scrubSwitches(true, only('no-sandbox', 'disable-gpu-sandbox'), false)).toEqual(['no-sandbox', 'disable-gpu-sandbox'])
    expect(scrubSwitches(true, only('no-sandbox', 'disable-gpu-sandbox'), true)).toEqual([])
    expect(scrubSwitches(true, all, true)).not.toContain('no-sandbox')
    expect(scrubSwitches(true, all, true)).toContain('disable-web-security')
  })

  it('all stay in an unpackaged build (pnpm dev, pnpm smoke)', () => {
    expect(scrubSwitches(false, all, false)).toEqual([])
  })
})

describe('the packaged binary', () => {
  // electron-builder flips these right before signing (`electronFuses`); a packaged Renshi then ignores --inspect and
  // SIGUSR1, and still runs ELECTRON_RUN_AS_NODE children (Copilot's CLI, the server.ts host).
  const config = readFileSync(join(__dirname, '../../../electron-builder.yml'), 'utf8')
  const fuses = /^electronFuses:\n((?: {2}.*\n)+)/m.exec(config)?.[1] ?? ''

  it('turns the inspect fuse off and keeps RunAsNode on', () => {
    expect(fuses).toMatch(/^ {2}enableNodeCliInspectArguments: false$/m)
    expect(fuses).toMatch(/^ {2}runAsNode: true$/m)
  })
})
