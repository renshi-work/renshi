import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '', keychain: true }))
vi.mock('electron', () => ({
  app: { getPath: () => userData.dir },
  safeStorage: {
    isEncryptionAvailable: () => userData.keychain,
    getSelectedStorageBackend: () => 'keychain',
    encryptString: (text: string) => Buffer.from(`enc:${text}`),
    decryptString: (data: Buffer) => {
      // Anything but what this mock wrote was encrypted by another keychain.
      if (!data.toString().startsWith('enc:')) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.')
      return data.toString().slice('enc:'.length)
    }
  }
}))
userData.dir = mkdtempSync(join(tmpdir(), 'renshi-secrets-'))

const { secretStore } = await import('./secrets')

describe('a secrets file that cannot be read', () => {
  it('reads as no secrets, is kept aside, and a new secret leaves the copy alone', () => {
    const file = join(userData.dir, 'agent-secrets.json')
    writeFileSync(file, '{"claude:apiKey": 42}')
    const store = secretStore('agent-secrets.json')
    expect(store.ids()).toEqual([])
    const [copy] = readdirSync(userData.dir).filter((f) => f.startsWith('agent-secrets.json.corrupt-'))
    expect(copy).toBeDefined()

    store.set('codex:apiKey', 'sk-1')
    expect(store.get('codex:apiKey')).toBe('sk-1')
    expect(readFileSync(join(userData.dir, copy!), 'utf8')).toBe('{"claude:apiKey": 42}')
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe('secrets this keychain cannot decrypt', () => {
  it('are listed as unreadable, read as missing, and leave the list once saved again', () => {
    const other = Buffer.from('v10 from another keychain').toString('base64')
    writeFileSync(join(userData.dir, 'app-secrets.json'), JSON.stringify({ 'linear:LINEAR_API_KEY': other, 'jira:JIRA_TOKEN': Buffer.from('enc:ok').toString('base64') }))
    const store = secretStore('app-secrets.json')
    const changes = vi.fn()
    store.onChange(changes)
    expect(store.unreadable()).toEqual(['linear:LINEAR_API_KEY'])
    expect(store.get('linear:LINEAR_API_KEY')).toBeUndefined()
    expect(store.get('jira:JIRA_TOKEN')).toBe('ok')
    expect(store.encrypted('linear:LINEAR_API_KEY')).toBe(other)

    store.set('linear:LINEAR_API_KEY', 'lin_api_1')
    expect(changes).toHaveBeenCalledTimes(1)
    expect(store.unreadable()).toEqual([])
    expect(store.get('linear:LINEAR_API_KEY')).toBe('lin_api_1')
  })

  it('are not worked out, nor remembered, while the keychain is not available', () => {
    const other = Buffer.from('v10 from another keychain').toString('base64')
    writeFileSync(join(userData.dir, 'later-secrets.json'), JSON.stringify({ 'claude:api-key:apiKey': other }))
    const store = secretStore('later-secrets.json')
    userData.keychain = false
    try {
      expect(store.unreadable()).toEqual([])
    } finally {
      userData.keychain = true
    }
    expect(store.unreadable()).toEqual(['claude:api-key:apiKey'])
  })
})
