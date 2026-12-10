import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTRACTS } from '../shared/contracts'
import { DEV_FEEDBACK_CHANNELS } from '../features/dev-feedback/shared'
import { contractChannel, contractEventType, EVENT_CHANNEL } from '../shared/ipc-contract'

/** Channels the preload names by hand (src/preload/index.ts): none, every call is a contract's. */
function handWrittenChannels(): string[] {
  const preload = readFileSync(join(__dirname, 'index.ts'), 'utf8')
  return [...preload.matchAll(/ipcRenderer\.(?:invoke|send|on)\(\s*'([^']+)'/g)].map((m) => m[1])
}

/** The channels outside contracts: the development-only feedback widget's (dropped from production builds) and `app:event`, which carries every contract's events. */
const OTHER_CHANNELS = [...Object.values(DEV_FEEDBACK_CHANNELS), EVENT_CHANNEL]

const contracts = Object.entries(CONTRACTS)
const channels = contracts.flatMap(([, contract]) => Object.keys(contract.calls).map((call) => contractChannel(contract, call)))

describe('CONTRACTS', () => {
  it('lists each contract under its own name, every name once', () => {
    for (const [key, contract] of contracts) expect(contract.name).toBe(key)
    const names = contracts.map(([, contract]) => contract.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('gives every call a channel of its own, and the preload names none by hand', () => {
    expect(new Set(channels).size).toBe(channels.length)
    expect(handWrittenChannels()).toEqual([])
    expect(channels.filter((channel) => OTHER_CHANNELS.includes(channel))).toEqual([])
  })

  it('gives every event its own type, <contract>:<event>', () => {
    const types = contracts.flatMap(([, contract]) => contract.events.map((event) => contractEventType(contract, event)))
    expect(new Set(types).size).toBe(types.length)
  })
})
