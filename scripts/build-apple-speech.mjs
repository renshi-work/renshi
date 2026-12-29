// Builds the Apple Speech helper (native/apple-speech/main.swift) into native/apple-speech/build/renshi-apple-speech,
// a universal (arm64 + x86_64) binary for macOS 26+, which dictation runs (src/features/dictation/main/engines/apple/)
// and electron-builder.yml ships in Resources/apple-speech/.
//
// Runs before every `pnpm build` and `pnpm dev`: elsewhere than macOS it does nothing, and on a Mac whose SDK is older
// than macOS 26 (no SpeechAnalyzer) it warns and skips, so the app simply has no Apple Speech. `--required`
// (release.yml) fails instead; any mac package without the helper stops in after-pack.cjs. Rebuilds only when the
// source is newer than the binary.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'native', 'apple-speech', 'main.swift')
const out = join(root, 'native', 'apple-speech', 'build', 'renshi-apple-speech')
const required = process.argv.includes('--required')
const MIN_SDK = 26

function skip(reason) {
  if (required) {
    console.error(`build-apple-speech: ${reason}`)
    process.exit(1)
  }
  console.warn(`build-apple-speech: skipped (${reason}); dictation will not offer Apple Speech`)
  process.exit(0)
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error) return { ok: false, out: result.error.message }
  return { ok: result.status === 0, out: `${result.stdout}${result.stderr}`.trim() }
}

if (process.platform !== 'darwin') process.exit(0)

const sdk = run('xcrun', ['--sdk', 'macosx', '--show-sdk-version'])
if (!sdk.ok) skip(`no Xcode command line tools: ${sdk.out}`)
if (Number.parseInt(sdk.out, 10) < MIN_SDK) skip(`the macOS SDK is ${sdk.out}, Apple Speech needs ${MIN_SDK}+ (Xcode 26)`)

if (existsSync(out) && statSync(out).mtimeMs >= statSync(source).mtimeMs) process.exit(0)

mkdirSync(dirname(out), { recursive: true })
const slices = []
for (const arch of ['arm64', 'x86_64']) {
  const slice = `${out}-${arch}`
  const built = run('xcrun', ['swiftc', '-O', '-swift-version', '5', '-target', `${arch}-apple-macos${MIN_SDK}.0`, source, '-o', slice])
  if (!built.ok) {
    console.error(`build-apple-speech: swiftc failed for ${arch}\n${built.out}`)
    process.exit(1)
  }
  slices.push(slice)
}
const tmp = `${out}.tmp`
const lipo = run('xcrun', ['lipo', '-create', ...slices, '-output', tmp])
for (const slice of slices) rmSync(slice, { force: true })
if (!lipo.ok) {
  console.error(`build-apple-speech: lipo failed\n${lipo.out}`)
  process.exit(1)
}
// Ad-hoc signed so it runs as is in `pnpm dev`; electron-builder signs it again with the app.
const sign = run('codesign', ['--force', '--sign', '-', tmp])
if (!sign.ok) console.warn(`build-apple-speech: ad-hoc signing failed: ${sign.out}`)
renameSync(tmp, out)
console.log(`build-apple-speech: built ${out}`)
