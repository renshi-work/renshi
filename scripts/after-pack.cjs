// electron-builder `afterPack` hook (electron-builder.yml): runs on each packaged app, before
// it is signed and turned into installers.
//
// node-pty ships prebuilds for every platform/arch it supports in one package
// (prebuilds/<platform>-<arch>/), and the Windows ones alone are ~58 MB (.node + .pdb). Each
// app keeps only its own. It also makes spawn-helper executable: the darwin-x64 one comes
// without the bit in node-pty 1.1.0, and without it every terminal fails on Intel Macs
// ("posix_spawnp failed"). It does the same for dictation's native packages (keepNativePackages), and on macOS
// checks that the Apple Speech helper is in. Last, it writes
// THIRD-PARTY-NOTICES.txt next to LICENSE (third-party-notices.cjs).
const { chmodSync, existsSync, readdirSync, rmSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { keepNativePackages } = require('./native-packages.cjs')
const { writeThirdPartyNotices } = require('./third-party-notices.cjs')

// builder-util's `Arch` enum.
const ARCH = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' }

function resourcesDir(context) {
  if (context.electronPlatformName === 'darwin' || context.electronPlatformName === 'mas') {
    return join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
  }
  return join(context.appOutDir, 'resources')
}

/** Every file under `dir`, recursively. */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else out.push(path)
  }
  return out
}

exports.default = async function afterPack(context) {
  const pty = join(resourcesDir(context), 'app.asar.unpacked', 'node_modules', 'node-pty')
  if (!existsSync(pty)) {
    throw new Error(`after-pack: node-pty is not unpacked at ${pty}; check asarUnpack in electron-builder.yml`)
  }
  const platform = context.electronPlatformName === 'mas' ? 'darwin' : context.electronPlatformName
  const arch = ARCH[context.arch]
  const keep = new Set(arch === 'universal' ? [`${platform}-x64`, `${platform}-arm64`] : [`${platform}-${arch}`])

  const prebuilds = join(pty, 'prebuilds')
  if (existsSync(prebuilds)) {
    for (const name of readdirSync(prebuilds)) {
      if (!keep.has(name)) rmSync(join(prebuilds, name), { recursive: true, force: true })
    }
  }
  // conpty.dll / OpenConsole.exe per Windows arch (third_party/conpty/<version>/win10-<arch>).
  const conpty = join(pty, 'third_party', 'conpty')
  if (platform !== 'win32') rmSync(join(pty, 'third_party'), { recursive: true, force: true })
  else if (existsSync(conpty)) {
    for (const version of readdirSync(conpty)) {
      for (const name of readdirSync(join(conpty, version))) {
        if (![...keep].some((dir) => dir.replace('win32-', 'win10-') === name)) {
          rmSync(join(conpty, version, name), { recursive: true, force: true })
        }
      }
    }
  }
  for (const file of walk(pty)) {
    // Debug symbols, never loaded.
    if (file.endsWith('.pdb')) rmSync(file, { force: true })
    else if (file.endsWith('/spawn-helper') || file.endsWith('\\spawn-helper')) chmodSync(file, 0o755)
  }

  // Linux has no prebuild: the addon must have been compiled (npmRebuild) into build/Release.
  if (platform === 'linux' && !existsSync(join(pty, 'build', 'Release', 'pty.node'))) {
    throw new Error('after-pack: node-pty was not compiled for Linux; build with -c.npmRebuild=true (pnpm dist:linux)')
  }

  // Dictation's Apple Speech helper (electron-builder.yml mac.extraResources), built in `pnpm build` only where the
  // macOS 26 SDK is: a mac build without it would quietly have no Apple Speech.
  if (platform === 'darwin') {
    const helper = join(resourcesDir(context), 'apple-speech', 'renshi-apple-speech')
    if (!existsSync(helper)) {
      throw new Error('after-pack: no Apple Speech helper; build it with `node scripts/build-apple-speech.mjs --required` (Xcode 26)')
    }
    chmodSync(helper, 0o755)
  }

  // transcribe-cpp's and koffi's native packages: the packed platform/arch's only (native-packages.cjs).
  const projectDir = context.packager.projectDir
  const native = keepNativePackages({ unpacked: join(resourcesDir(context), 'app.asar.unpacked', 'node_modules'), projectDir, platform, arch })
  console.log(`  • native packages  kept=${native.kept.join(',') || 'none'} fetched=${native.fetched.join(',') || 'none'}`)

  // The dependencies' licenses and notices, readable outside app.asar (third-party-notices.cjs).
  const electronVersion = require(require.resolve('electron/package.json', { paths: [projectDir] })).version
  const count = writeThirdPartyNotices({ resourcesDir: resourcesDir(context), projectDir, electronVersion })
  console.log(`  • wrote THIRD-PARTY-NOTICES.txt  packages=${count}`)
}
