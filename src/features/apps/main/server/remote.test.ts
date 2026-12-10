import { describe, expect, it } from 'vitest'
import { asJson, describeExports, exportAt, remoteExports, type ExportPath } from './remote'

describe("server.ts's exports across the process", () => {
  const exports = {
    hello: (name: string) => `hello ${name}`,
    background: { every: '5m', run: () => 'checked' },
    onNotification: { read: (n: { id: string }, read: boolean) => `${n.id} ${read}` },
    notificationActions: [{ id: 'close', label: 'Close', run: () => 'closed' }],
    notificationKinds: { mention: { label: 'Mentions', banner: false } },
    when: new Date(0),
    hidden: Symbol('x')
  }

  it('turns each function into a path, keeping the data', () => {
    expect(describeExports(exports)).toEqual({
      hello: { $fn: ['hello'] },
      background: { every: '5m', run: { $fn: ['background', 'run'] } },
      onNotification: { read: { $fn: ['onNotification', 'read'] } },
      notificationActions: [{ id: 'close', label: 'Close', run: { $fn: ['notificationActions', 0, 'run'] } }],
      notificationKinds: { mention: { label: 'Mentions', banner: false } },
      when: new Date(0)
    })
  })

  it('rebuilds callable functions that reach the host by path, nested ones too', async () => {
    const calls: [ExportPath, unknown[]][] = []
    const remote = remoteExports(describeExports(exports), async (path, args) => {
      calls.push([path, args])
      const { fn, self } = exportAt(exports, path)
      return asJson(await (fn as (...a: unknown[]) => unknown).apply(self, args))
    })
    expect(await (remote.hello as (n: string) => Promise<string>)('you')).toBe('hello you')
    expect(await (remote.background as { run: () => Promise<string> }).run()).toBe('checked')
    expect(await (remote.onNotification as { read: (n: object, r: boolean) => Promise<string> }).read({ id: 'a' }, true)).toBe('a true')
    expect(await (remote.notificationActions as { run: () => Promise<string> }[])[0].run()).toBe('closed')
    expect((remote.background as { every: string }).every).toBe('5m')
    expect(calls.map(([path]) => path)).toEqual([['hello'], ['background', 'run'], ['onNotification', 'read'], ['notificationActions', 0, 'run']])
  })

  it('calls a nested function on the object it hangs from, as main did in place', () => {
    const counter = { n: 41, next() { return ++this.n } }
    const { fn, self } = exportAt({ counter }, ['counter', 'next'])
    expect((fn as () => number).call(self)).toBe(42)
  })

  it("reads a class instance's methods and leaves out cycles", () => {
    class Check {
      every = '1m'
      run() {
        return 'ran'
      }
    }
    const loop: Record<string, unknown> = { name: 'loop' }
    loop.self = loop
    expect(describeExports({ background: new Check(), loop })).toEqual({ background: { every: '1m', run: { $fn: ['background', 'run'] } }, loop: { name: 'loop' } })
  })

  it('answers JSON, as callServer did', () => {
    expect(asJson({ a: 1, f: () => 1, d: new Date(0) })).toEqual({ a: 1, d: '1970-01-01T00:00:00.000Z' })
    expect(asJson(undefined)).toBeUndefined()
  })
})
