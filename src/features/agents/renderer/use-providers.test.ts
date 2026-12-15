import { expect, it, vi } from 'vitest'
import type { ProviderStatus } from '../shared'

const answers: Array<(statuses: ProviderStatus[]) => void> = []
vi.mock('@/lib/clients', () => ({
  systemClient: { on: () => () => {}, providers: () => new Promise<ProviderStatus[]>((resolve) => answers.push(resolve)) }
}))
vi.mock('react', async (original) => ({ ...(await original<object>()), useSyncExternalStore: (_: unknown, read: () => unknown) => read() }))
const { refreshProviders, startLook, useProviders } = await import('./use-providers')

const claude = (detail: string): ProviderStatus[] => [{ id: 'claude', installed: true, detail, connection: 'account', secrets: [] }]

it('drops a look that answers after a later one', async () => {
  const startup = startLook()
  const check = refreshProviders()
  answers.at(-1)!(claude('too old'))
  await check
  startup(claude('from before the path changed'))
  expect(useProviders()[0].detail).toBe('too old')
  startLook()(claude('updated'))
  expect(useProviders()[0].detail).toBe('updated')
})
