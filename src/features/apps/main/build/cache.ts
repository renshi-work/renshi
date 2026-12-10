/**
 * A small cache of jobs by key (builds, migrations to write, migration trials): the one used last goes to the end, the
 * oldest out past `kept`. A job that fails, or whose result `keep` refuses, is not kept: the next call tries again.
 */
export function remember<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>, keep: (result: T) => boolean = () => true, kept = 16): Promise<T> {
  const found = cache.get(key)
  cache.delete(key)
  const job = found ?? make()
  cache.set(key, job)
  for (const old of cache.keys()) {
    if (cache.size <= kept) break
    cache.delete(old)
  }
  if (!found) {
    const drop = () => cache.get(key) === job && cache.delete(key)
    job.then((result) => !keep(result) && drop(), drop)
  }
  return job
}
