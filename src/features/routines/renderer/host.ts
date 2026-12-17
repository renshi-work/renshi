/** What the routines' screens and cards ask of the app around them, given once by App (`configureRoutines`). */
export interface RoutinesHost {
  /** The Routines screen, on a routine when one is named. */
  show(id?: string): void
  openSession(id: string): void
  /** New session with `text` in its box, not sent. */
  newSession(text: string): void
}

let host: RoutinesHost | null = null

export function configureRoutines(app: RoutinesHost) {
  host = app
}

export function routinesHost(): RoutinesHost {
  if (!host) throw new Error('The routines have no app yet.')
  return host
}
