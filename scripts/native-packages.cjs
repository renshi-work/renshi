// Dictation's native code, per platform/arch (called by after-pack.cjs): transcribe-cpp loads `@transcribe-cpp/<platform>-<arch>-*`
// (its libraries) and koffi `@koromix/koffi-<platform>-<arch>` (its addon), both unpacked from app.asar. A package manager
// installs only the machine's own, so a runner that packs another arch (the arm64 Mac packs x64, the x64 Windows
// runner packs arm64) has the wrong one: each packed app keeps only its arch's packages, and the missing one is fetched
// from the npm registry at the version and integrity pnpm-lock.yaml pins. transcribe-cpp has no Windows arm64 build:
// there the local engine reports `engine-failed` and the app still runs.
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

/** Each native family: its scope folder, the package naming its builds (optionalDependencies), and which fit an arch. */
const FAMILIES = [
  { scope: '@transcribe-cpp', parent: 'transcribe-cpp', fits: (name, platform, arch) => name.startsWith(`${platform}-${arch}-`) },
  { scope: '@koromix', parent: 'koffi', fits: (name, platform, arch) => name === `koffi-${platform}-${arch}` }
]

/**
 * The `sha512-…` integrity pnpm-lock.yaml records for `name@version`. Read with `\n` line ends: a Windows checkout
 * (Git's core.autocrlf, as on GitHub's Windows runners) has `\r\n`.
 */
function lockedIntegrity(projectDir, name, version) {
  const lock = readFileSync(join(projectDir, 'pnpm-lock.yaml'), 'utf8').replace(/\r\n/g, '\n')
  const key = `'${name}@${version}':`
  const at = lock.indexOf(`\n  ${key}\n`)
  const found = at < 0 ? null : /resolution: \{integrity: (sha512-[A-Za-z0-9+/=]+)\}/.exec(lock.slice(at, at + 400))
  if (!found) throw new Error(`native-packages: ${name}@${version} is not in pnpm-lock.yaml`)
  return found[1]
}

/** Downloads `name@version` from the registry, checks it against the lockfile and unpacks it to `dest`. */
function fetchPackage(projectDir, name, version, dest) {
  const integrity = lockedIntegrity(projectDir, name, version)
  const work = mkdtempSync(join(tmpdir(), 'renshi-native-'))
  try {
    // npm is a .cmd shim on Windows, which only runs through a shell.
    const packed = spawnSync('npm', ['pack', `${name}@${version}`, '--pack-destination', work, '--silent'], {
      encoding: 'utf8',
      shell: process.platform === 'win32'
    })
    if (packed.status !== 0) throw new Error(`native-packages: npm pack ${name}@${version} failed: ${packed.stderr}`)
    const tarball = readdirSync(work).find((f) => f.endsWith('.tgz'))
    if (!tarball) throw new Error(`native-packages: npm pack ${name}@${version} wrote no tarball`)
    const sha = `sha512-${createHash('sha512').update(readFileSync(join(work, tarball))).digest('base64')}`
    if (sha !== integrity) throw new Error(`native-packages: ${name}@${version} does not match pnpm-lock.yaml's integrity`)
    const out = join(work, 'out')
    mkdirSync(out)
    // Paths relative to `work`: GNU tar (first on a Windows runner's PATH, from Git) reads `C:\…` as a remote `host:path`.
    const untar = spawnSync('tar', ['-xzf', tarball, '-C', 'out'], { cwd: work, encoding: 'utf8' })
    if (untar.status !== 0) throw new Error(`native-packages: could not unpack ${tarball}: ${untar.stderr}`)
    cpSync(join(out, 'package'), dest, { recursive: true })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/**
 * In `unpacked` (app.asar.unpacked/node_modules): removes every native package that is not `platform`/`arch`'s and
 * fetches the one that is when it is missing. Returns what it kept and fetched.
 */
function keepNativePackages({ unpacked, projectDir, platform, arch }) {
  const archs = arch === 'universal' ? ['x64', 'arm64'] : [arch]
  const kept = []
  const fetched = []
  for (const family of FAMILIES) {
    const parentJson = join(unpacked, family.parent, 'package.json')
    if (!existsSync(parentJson)) throw new Error(`native-packages: ${family.parent} is not unpacked at ${parentJson}; check asarUnpack in electron-builder.yml`)
    const scopeDir = join(unpacked, family.scope)
    const fits = (name) => archs.some((a) => family.fits(name, platform, a))
    for (const name of existsSync(scopeDir) ? readdirSync(scopeDir) : []) {
      if (fits(name)) kept.push(`${family.scope}/${name}`)
      else rmSync(join(scopeDir, name), { recursive: true, force: true })
    }
    const builds = JSON.parse(readFileSync(parentJson, 'utf8')).optionalDependencies || {}
    for (const [full, version] of Object.entries(builds)) {
      const name = full.slice(family.scope.length + 1)
      if (!full.startsWith(`${family.scope}/`) || !fits(name) || existsSync(join(scopeDir, name))) continue
      fetchPackage(projectDir, full, version, join(scopeDir, name))
      fetched.push(full)
    }
  }
  return { kept, fetched }
}

module.exports = { keepNativePackages }
