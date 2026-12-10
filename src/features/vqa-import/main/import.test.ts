import { createCipheriv, pbkdf2Sync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createVqaImport, type ImportStore, type VqaImportHost } from './import'

/** A value vQA's safeStorage wrote on macOS with its keychain password. */
const vqaValue = (text: string, password = 'vqa-password') => {
  const cipher = createCipheriv('aes-128-cbc', pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1'), Buffer.alloc(16, 0x20))
  return Buffer.concat([Buffer.from('v10'), cipher.update(text, 'utf8'), cipher.final()]).toString('base64')
}

/** A store whose `unreadable` keys are the values not saved by `set` (this keychain's). */
function fakeStore(values: Record<string, string>): ImportStore & { saved: Record<string, string> } {
  const saved: Record<string, string> = {}
  const listeners = new Set<() => void>()
  return {
    saved,
    unreadable: () => Object.keys(values).filter((id) => !(id in saved)),
    encrypted: (id) => values[id],
    set(id, secret) {
      saved[id] = secret
      listeners.forEach((l) => l())
    },
    onChange: (l) => (listeners.add(l), () => listeners.delete(l))
  }
}

function host(over: Partial<VqaImportHost> = {}) {
  let shown = false
  const inUseChanged = new Set<() => void>()
  const agents = fakeStore({ 'claude:api-key:apiKey': vqaValue('sk-ant-1') })
  const apps = fakeStore({ 'inst1:LINEAR_API_KEY': vqaValue('lin_api_1') })
  const h: VqaImportHost = {
    system: 'mac',
    eligible: true,
    stores: { agents, apps },
    inUse: { agents: () => true, apps: () => true },
    onInUseChange: (l) => void inUseChanged.add(l),
    agentName: (id) => (id === 'claude' ? 'Claude Code' : undefined),
    holderName: () => 'Linear',
    shown: { read: () => shown, write: () => void (shown = true) },
    hasOldKeychainItem: async () => true,
    oldKeychainPassword: async () => 'vqa-password',
    hasOldApp: () => true,
    removeOldApp: async () => true,
    changed: vi.fn(),
    track: vi.fn(),
    ...over
  }
  return { h, agents, apps, settingsChanged: () => inUseChanged.forEach((l) => l()) }
}

describe('the first launch after the rename', () => {
  it('counts the keys to bring over, and shows on one launch only', async () => {
    const { h } = host()
    const first = await createVqaImport(h).firstLaunch()
    expect(first).toMatchObject({ show: true, keys: 2, canBringOver: true, oldApp: true })
    expect(first.left).toEqual([
      { kind: 'agent', provider: 'claude', name: 'Claude Code' },
      { kind: 'app', holderId: 'inst1', name: 'Linear' }
    ])
    expect((await createVqaImport(h).firstLaunch()).show).toBe(false)
  })

  it('shows nothing when there is nothing to do, and remembers that', async () => {
    const { h } = host({ stores: { agents: fakeStore({}), apps: fakeStore({}) }, hasOldApp: () => false })
    expect((await createVqaImport(h).firstLaunch()).show).toBe(false)
    expect(h.shown.read()).toBe(true)
  })

  it('never shows outside the default data folder or while the app is still vQA', async () => {
    const { h } = host({ eligible: false })
    expect(await createVqaImport(h).firstLaunch()).toMatchObject({ show: false, oldApp: false, canBringOver: false })
    expect(h.shown.read()).toBe(false)
  })

  it('brings every key over with the keychain password and saves it again', async () => {
    const { h, agents, apps } = host()
    const result = await createVqaImport(h).bringOver()
    expect(result).toEqual({ outcome: 'done', brought: 2, left: [] })
    expect(agents.saved).toEqual({ 'claude:api-key:apiKey': 'sk-ant-1' })
    expect(apps.saved).toEqual({ 'inst1:LINEAR_API_KEY': 'lin_api_1' })
  })

  it('names the keys it could not bring over', async () => {
    const { h } = host({ stores: { agents: fakeStore({ 'claude:api-key:apiKey': vqaValue('sk-ant-1') }), apps: fakeStore({ 'inst1:LINEAR_API_KEY': vqaValue('lin', 'another') }) } })
    expect(await createVqaImport(h).bringOver()).toEqual({ outcome: 'partial', brought: 1, left: [{ kind: 'app', holderId: 'inst1', name: 'Linear' }] })
  })

  it('brings nothing over when macOS was refused', async () => {
    const { h, agents } = host({ oldKeychainPassword: async () => null })
    expect((await createVqaImport(h).bringOver()).outcome).toBe('failed')
    expect(agents.saved).toEqual({})
  })

  it('tells Settings when a key is saved again', async () => {
    const { h, agents } = host()
    createVqaImport(h)
    agents.set('claude:api-key:apiKey', 'sk-new')
    await vi.waitFor(() => expect(h.changed).toHaveBeenCalledWith({ agents: [], apps: ['inst1:LINEAR_API_KEY'], canBringOver: true }))
  })

  it('offers no bring-over off macOS', async () => {
    const { h } = host({ system: 'linux', hasOldApp: () => false })
    expect(await createVqaImport(h).firstLaunch()).toMatchObject({ show: true, keys: 2, canBringOver: false })
  })

  it('neither counts nor brings over a key that no longer applies (another connection, a key the app dropped)', async () => {
    const agents = fakeStore({ 'claude:api-key:apiKey': vqaValue('sk-ant-1'), 'claude:bedrock:apiKey': vqaValue('b') })
    const apps = fakeStore({ 'inst1:LINEAR_API_KEY': vqaValue('lin_api_1'), 'gone:OLD_KEY': vqaValue('old') })
    const inUse = { agents: (id: string) => id.startsWith('claude:api-key:'), apps: (id: string) => id.startsWith('inst1:') }
    const { h } = host({ stores: { agents, apps }, inUse })
    const vqaImport = createVqaImport(h)
    expect(await vqaImport.firstLaunch()).toMatchObject({ show: true, keys: 2 })
    expect(await vqaImport.unreadable()).toEqual({ agents: ['claude:api-key:apiKey'], apps: ['inst1:LINEAR_API_KEY'], canBringOver: true })
    expect(await vqaImport.bringOver()).toEqual({ outcome: 'done', brought: 2, left: [] })
    // Left as they were: never deleted.
    expect(agents.saved).toEqual({ 'claude:api-key:apiKey': 'sk-ant-1' })
    expect(agents.unreadable()).toEqual(['claude:bedrock:apiKey'])
    expect(apps.unreadable()).toEqual(['gone:OLD_KEY'])
  })

  it('tells Settings again when a settings change makes a key apply, and only on a change', async () => {
    let bedrock = false
    const agents = fakeStore({ 'claude:bedrock:apiKey': vqaValue('b') })
    const { h, settingsChanged } = host({ stores: { agents, apps: fakeStore({}) }, inUse: { agents: () => bedrock, apps: () => true } })
    createVqaImport(h)
    settingsChanged()
    await vi.waitFor(() => expect(h.changed).toHaveBeenCalledWith({ agents: [], apps: [], canBringOver: false }))
    bedrock = true
    settingsChanged()
    await vi.waitFor(() => expect(h.changed).toHaveBeenLastCalledWith({ agents: ['claude:bedrock:apiKey'], apps: [], canBringOver: true }))
    settingsChanged()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(h.changed).toHaveBeenCalledTimes(2)
  })

  it('asks macOS for nothing when there is nothing to bring over, or no way to', async () => {
    for (const over of [
      { stores: { agents: fakeStore({}), apps: fakeStore({}) } },
      { hasOldKeychainItem: async () => false },
      { system: 'linux' as const },
      { eligible: false }
    ]) {
      const oldKeychainPassword = vi.fn(async () => 'vqa-password')
      const { h } = host({ ...over, oldKeychainPassword })
      expect(await createVqaImport(h).bringOver()).toEqual({ outcome: 'done', brought: 0, left: [] })
      expect(oldKeychainPassword).not.toHaveBeenCalled()
    }
  })

  it('counts nothing left as done, even with nothing decrypted', async () => {
    const agents = fakeStore({ 'claude:api-key:apiKey': vqaValue('sk-ant-1') })
    // The key is saved again from elsewhere while macOS asks.
    const { h } = host({
      stores: { agents, apps: fakeStore({}) },
      oldKeychainPassword: async () => {
        agents.set('claude:api-key:apiKey', 'typed')
        return 'vqa-password'
      }
    })
    expect(await createVqaImport(h).bringOver()).toEqual({ outcome: 'done', brought: 0, left: [] })
  })

  it('works out nothing after the first launch, and answers concurrent asks the same', async () => {
    const hasOldKeychainItem = vi.fn(async () => true)
    const { h } = host({ hasOldKeychainItem })
    h.shown.write()
    expect(await createVqaImport(h).firstLaunch()).toMatchObject({ show: false, keys: 0, canBringOver: false, oldApp: false })
    expect(hasOldKeychainItem).not.toHaveBeenCalled()

    const fresh = host().h
    const vqaImport = createVqaImport(fresh)
    const [a, b] = await Promise.all([vqaImport.firstLaunch(), vqaImport.firstLaunch()])
    expect(a.show).toBe(true)
    expect(b).toBe(a)
  })
})
