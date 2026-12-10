// `pnpm dist` / `pnpm release`: builds the app, then the installers of the OS this runs on
// (electron-builder.yml). Arguments are passed on to electron-builder (`--publish never`, ...).
// Linux compiles node-pty for Electron (it ships no Linux prebuild); macOS and Windows use the
// prebuilds. `pnpm dist:mac|win|linux` pick an OS explicitly.
import { spawnSync } from 'node:child_process'

const PLATFORMS = { darwin: ['--mac'], win32: ['--win'], linux: ['--linux', '-c.npmRebuild=true'] }

const flags = PLATFORMS[process.platform]
if (!flags) {
  console.error(`No installers for ${process.platform}`)
  process.exit(1)
}

function run(command, args) {
  // pnpm is a .cmd shim on Windows, which only runs through a shell.
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('pnpm', ['build'])
run('pnpm', ['exec', 'electron-builder', ...flags, ...process.argv.slice(2)])
