/**
 * What the Swift helper (native/apple-speech/main.swift) prints, one JSON object per line on stdout.
 *
 * `status`: one `status` line. `transcribe <locale>`: `locale`, `pack` lines while macOS fetches the speech pack,
 * `ready`, then `partial` lines while raw 16 kHz mono float32 PCM comes on stdin, and after stdin's EOF one `final`
 * line (exit 0); or an `error` line at any point (exit 1). Cancel = kill.
 */
export type HelperMessage =
  | { type: 'status'; available: boolean; locales: string[]; installed: string[]; systemLocale?: string; authorization?: string }
  | { type: 'locale'; locale: string }
  | { type: 'pack'; progress: number }
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'error'; code: HelperErrorCode; message: string }

export type HelperErrorCode = 'language' | 'pack-failed' | 'unavailable' | 'failed'

/** A line of the helper's output, or undefined for anything else (a stray log line). */
export function parseHelperLine(line: string): HelperMessage | undefined {
  const text = line.trim()
  if (!text.startsWith('{')) return undefined
  try {
    const message = JSON.parse(text) as HelperMessage
    return typeof message?.type === 'string' ? message : undefined
  } catch {
    return undefined
  }
}

/** Calls `onLine` with each whole line of a stream's chunks. */
export function lineSplitter(onLine: (line: string) => void): (chunk: Buffer | string) => void {
  let rest = ''
  return (chunk) => {
    rest += chunk.toString()
    let at: number
    while ((at = rest.indexOf('\n')) >= 0) {
      onLine(rest.slice(0, at))
      rest = rest.slice(at + 1)
    }
  }
}
