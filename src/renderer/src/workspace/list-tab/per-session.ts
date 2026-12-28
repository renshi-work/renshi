/** A value kept per session until Renshi quits (a tab is not mounted while another one shows): `initial` until one is kept. */
export function perSession<T>(initial: () => T) {
  const kept = new Map<string, T>()
  return {
    get: (sessionId: string): T => (kept.has(sessionId) ? (kept.get(sessionId) as T) : initial()),
    set: (sessionId: string, value: T) => void kept.set(sessionId, value)
  }
}
