import { describe, expect, it } from 'vitest'
import { QueryCache, queryCacheKey } from './query-cache'

/** A load the test answers by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('QueryCache', () => {
  it('shows the last answer while it asks again, and asks once for two pages at the same time', async () => {
    const cache = new QueryCache('b1')
    let calls = 0
    await cache.fetch('k', async () => ++calls)
    expect(cache.state('k')).toEqual({ data: 1, loading: false })

    const next = deferred<number>()
    const first = cache.fetch('k', () => next.promise)
    const second = cache.fetch('k', async () => ++calls)
    expect(cache.state('k')).toEqual({ data: 1, loading: true })
    next.resolve(2)
    await Promise.all([first, second])
    expect(cache.state('k')).toEqual({ data: 2, loading: false })
    expect(calls).toBe(1)
  })

  it('does not ask again within `fresh`, unless forced', async () => {
    let now = 1000
    const cache = new QueryCache('b1', () => now)
    let calls = 0
    const load = async () => ++calls
    await cache.fetch('k', load, { fresh: 60_000 })
    now += 30_000
    await cache.fetch('k', load, { fresh: 60_000 })
    expect(calls).toBe(1)
    await cache.fetch('k', load, { fresh: 60_000, force: true })
    expect(calls).toBe(2)
    now += 61_000
    await cache.fetch('k', load, { fresh: 60_000 })
    expect(calls).toBe(3)
  })

  it('keeps the data when a load fails, and asks again next time', async () => {
    const cache = new QueryCache('b1', () => 1000)
    await cache.fetch('k', async () => 'old')
    await cache.fetch('k', async () => Promise.reject(new Error('offline')), { force: true })
    expect(cache.state('k')).toEqual({ data: 'old', error: 'offline', loading: false })
    await cache.fetch('k', async () => 'new')
    expect(cache.state('k')).toEqual({ data: 'new', loading: false })
  })

  it('drops the answer of a load another one followed', async () => {
    const cache = new QueryCache('b1')
    const slow = deferred<string>()
    const first = cache.fetch('k', () => slow.promise)
    await cache.fetch('k', async () => 'second', { force: true })
    slow.resolve('first')
    await first
    expect(cache.state('k').data).toBe('second')
  })

  it('on Reload asks everything again, still showing what it had, and drops a load already on its way', async () => {
    const cache = new QueryCache('b1', () => 1000)
    await cache.fetch('a', async () => 'a1', { fresh: 60_000 })
    const before = deferred<string>()
    void cache.fetch('b', () => before.promise)
    cache.stale()
    expect(cache.state('a')).toEqual({ data: 'a1', loading: false })
    expect(cache.state('b').loading).toBe(false)
    before.resolve('from before the reload')
    await cache.fetch('a', async () => 'a2', { fresh: 60_000 })
    await cache.fetch('b', async () => 'b2')
    expect(cache.state('a').data).toBe('a2')
    expect(cache.state('b').data).toBe('b2')
  })

  it('keeps a question with no answer yet loading when the page asks again at once', () => {
    const cache = new QueryCache('b1')
    void cache.fetch('new', () => deferred().promise)
    cache.stale(true)
    expect(cache.state('new')).toEqual({ loading: true })
  })

  it('forgets only the answers no page reads', async () => {
    const cache = new QueryCache('b1')
    cache.subscribe('read', () => {})
    await cache.fetch('read', async () => 'a')
    await cache.fetch('gone', async () => null)
    cache.forget()
    expect(cache.state('read').data).toBe('a')
    expect(cache.state('gone')).toEqual({ loading: true })
  })

  it('tells each page that reads the query', async () => {
    const cache = new QueryCache('b1')
    const heard: string[] = []
    const off = cache.subscribe('k', () => heard.push('sidebar'))
    cache.subscribe('k', () => heard.push('session'))
    await cache.fetch('k', async () => 1)
    off()
    await cache.fetch('k', async () => 2)
    expect(heard).toEqual(['sidebar', 'session', 'sidebar', 'session', 'session', 'session'])
  })

  it('keeps 100 answers, never one a page reads', async () => {
    const cache = new QueryCache('b1')
    cache.subscribe('read', () => {})
    for (let i = 0; i < 150; i++) await cache.fetch(`k${i}`, async () => i)
    expect(cache.size).toBe(100)
    expect(cache.state('read').loading).toBe(true)
    expect(cache.state('k149').data).toBe(149)
    expect(cache.state('k0').data).toBeUndefined()
  })
})

describe('queryCacheKey', () => {
  it('names a query by its key and its deps', () => {
    expect(queryCacheKey('issues', ['assigned', false])).toBe('["issues","assigned",false]')
    expect(queryCacheKey('issues', ['assigned', false])).not.toBe(queryCacheKey('issues', ['created', false]))
  })
})
