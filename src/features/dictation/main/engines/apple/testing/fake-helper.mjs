// A scripted Apple Speech helper for speech.test.ts, speaking native/apple-speech/main.swift's protocol (protocol.ts).
// FAKE_SPEECH (JSON) sets what it does: `locales`, `systemLocale`, `available`; `pack` (progress steps fetched before
// `ready`), `fail` (`language` | `pack-failed` | `failed`: an error line, exit 1), `crash` (exit 3 before ready),
// `hang` (never answers the end of the audio). Each 4 bytes of audio is a float sample; a partial line after each chunk
// says how many it got so far, and the final text lists the locale and the total.
const config = { available: true, locales: ['en-US', 'fr-BE', 'fr-FR'], systemLocale: 'en-US', ...JSON.parse(process.env.FAKE_SPEECH || '{}') }
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const [command, locale] = process.argv.slice(2)
if (command === 'status') {
  process.stdout.write('a stray log line\n')
  say({ type: 'status', available: config.available, locales: config.locales, installed: [], systemLocale: config.systemLocale })
  process.exit(0)
}

if (command !== 'transcribe') process.exit(2)
if (config.crash) process.exit(3)
if (config.fail === 'language') {
  say({ type: 'error', code: 'language', message: `no ${locale}` })
  process.exit(1)
}
say({ type: 'locale', locale })
for (const progress of config.pack ?? []) {
  say({ type: 'pack', progress })
  await sleep(5)
}
if (config.fail === 'pack-failed') {
  say({ type: 'error', code: 'pack-failed', message: 'The network went away.' })
  process.exit(1)
}
say({ type: 'ready' })

let bytes = 0
process.stdin.on('data', (chunk) => {
  bytes += chunk.length
  say({ type: 'partial', text: `heard ${bytes / 4}` })
  // Twice the same: the engine passes it on once.
  say({ type: 'partial', text: `heard ${bytes / 4}` })
})
process.stdin.on('end', () => {
  if (config.hang) return
  if (config.fail === 'failed') {
    say({ type: 'error', code: 'failed', message: 'The analyzer stopped.' })
    process.exit(1)
  }
  say({ type: 'final', text: `${locale}: ${bytes / 4} samples` })
  process.exit(0)
})
