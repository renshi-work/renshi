// Writes THIRD-PARTY-NOTICES.txt next to LICENSE and NOTICE in a packaged app (called by after-pack.cjs): the license
// and notice files of every package inside app.asar, plus the third-party material compiled into Renshi's own code.
// MIT and the other licenses ask for their notice in every copy, and an installer user cannot read inside app.asar.
const { existsSync, readFileSync, readdirSync, statSync, writeFileSync } = require('node:fs')
const { join, normalize, relative } = require('node:path')
const asar = require('@electron/asar')

/** A package root inside the archive: `node_modules/<name>/package.json`, scoped or nested. */
const PACKAGE_JSON = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/
/** License and notice files at a package's root. */
const LEGAL_FILE = /^(licen[cs]e|copying|notice|third[-_]?party[-_]?notices)([-._].*)?$/i

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

const RULE = '='.repeat(80)

/** What a package's own files leave out, added to its entry. By package name. */
const MISSING_NOTICES = {
  // The NOTICE of https://github.com/openai/codex, which its npm package does not carry.
  '@openai/codex': `OpenAI Codex
Copyright 2025 OpenAI

This project includes code derived from Ratatui (https://github.com/ratatui/ratatui), licensed under the MIT license.
Copyright (c) 2016-2022 Florian Dehau
Copyright (c) 2023-2025 The Ratatui Developers`,
  // The icon font of Playwright's trace viewer, recorder and dashboard (codicon*.ttf under lib/vite).
  'playwright-core': `This package includes the Codicons font (https://github.com/microsoft/vscode-codicons), Copyright (c) Microsoft
Corporation, licensed under the Creative Commons Attribution 4.0 International License
(https://creativecommons.org/licenses/by/4.0/legalcode). Renshi ships it as Playwright packages it, without changes.`
}

/** Every file under `dir`, recursively. */
function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walkFiles(path, out)
    else out.push(path)
  }
  return out
}

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license
  if (pkg.license && pkg.license.type) return pkg.license.type
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type || l).join(' OR ')
  return 'not declared'
}

function authorOf(pkg) {
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author && pkg.author.name
  return author || null
}

/** What stands in for a missing license file: the declared license, its holder, and where its text is. */
function fallbackText(pkg) {
  const license = licenseOf(pkg)
  const author = authorOf(pkg)
  const lines = [`No license file in this package. Its package.json declares: ${license}.`]
  if (author) lines.push(`Copyright (c) ${author}`)
  if (/^(MIT|ISC|0BSD)$/.test(license)) lines.push(`The ${license} permission notice applies (the MIT text is at the end of this file).`)
  if (license === 'Apache-2.0') lines.push('The Apache License 2.0 text is in the LICENSE file next to this one.')
  return lines.join('\n')
}

/**
 * One entry per package name and version inside `archive` (an app.asar path). A file that cannot be read stops the
 * build: skipping it would ship an app without that package's notice.
 */
function packagesIn(archive) {
  // Unpacked files are read from app.asar.unpacked: after-pack.cjs removes some (another platform's native builds) and
  // adds others (the packed arch's, fetched: native-packages.cjs), so the disk, not the archive's index, says what ships.
  const unpackedRoot = `${archive}.unpacked`
  const onDisk = new Set(existsSync(unpackedRoot) ? walkFiles(unpackedRoot).map((f) => relative(unpackedRoot, f).replace(/\\/g, '/')) : [])
  const listed = asar.listPackage(archive, { isPack: false }).map((f) => f.replace(/\\/g, '/').replace(/^\//, ''))
  const listedSet = new Set(listed)
  const packed = (file) => {
    const entry = asar.statFile(archive, normalize(file), false)
    return !entry.unpacked && !entry.files
  }
  const files = [...listed.filter((f) => onDisk.has(f) || packed(f)), ...[...onDisk].filter((f) => !listedSet.has(f))]
  const byDir = new Map()
  for (const file of files) {
    const slash = file.lastIndexOf('/')
    const dir = file.slice(0, slash)
    if (!byDir.has(dir)) byDir.set(dir, [])
    byDir.get(dir).push(file.slice(slash + 1))
  }
  // asar splits a path on the OS's separator: on Windows it finds nothing under a path written with "/".
  const read = (path) =>
    (onDisk.has(path) ? readFileSync(join(unpackedRoot, path)) : asar.extractFile(archive, normalize(path))).toString('utf8')
  const seen = new Map()
  for (const file of files) {
    if (!PACKAGE_JSON.test(file)) continue
    const dir = file.slice(0, -'/package.json'.length)
    const json = read(file)
    let pkg
    try {
      pkg = JSON.parse(json)
    } catch {
      continue
    }
    if (!pkg.name || !pkg.version) continue
    const key = `${pkg.name}@${pkg.version}`
    if (seen.has(key)) continue
    // At the package's root, or in its licenses/ folder (transcribe-cpp's native packages: theirs, ggml's, Silero's…).
    const legal = [
      ...(byDir.get(dir) || []).filter((name) => LEGAL_FILE.test(name)),
      ...(byDir.get(`${dir}/licenses`) || []).filter((name) => LEGAL_FILE.test(name)).map((name) => `licenses/${name}`)
    ].sort()
    const texts = legal.map((name) => ({ name, text: read(`${dir}/${name}`).trim() }))
    if (!texts.length) texts.push({ name: null, text: fallbackText(pkg) })
    if (Object.hasOwn(MISSING_NOTICES, pkg.name)) texts.push({ name: null, text: MISSING_NOTICES[pkg.name] })
    seen.set(key, { key, license: licenseOf(pkg), texts })
  }
  if (!seen.size) throw new Error(`third-party-notices: no package found in ${archive}`)
  return [...seen.values()].sort((a, b) => a.key.localeCompare(b.key))
}

/** Third-party material copied into Renshi's own code, with the file in the repository that holds its notice. */
function copiedMaterial(projectDir) {
  const file = (path) => readFileSync(join(projectDir, path), 'utf8').trim()
  return [
    { what: 'Agent marks (Lobe Icons): the agent logos in the agent menus', text: file('src/features/agents/renderer/marks-LICENSE.md') },
    { what: 'File-type icons (vscode-icons)', text: file('src/renderer/src/assets/file-types/LICENSE') },
    { what: "Grammars and themes of the code highlighter (compiled into Renshi's pages)", text: file('src/renderer/src/lib/highlighter-LICENSE.md') },
    {
      what: 'shadcn/ui: the components of @renshi/design and the rules of the shadcn skill shipped inside the build-app skill',
      text: file('.agents/skills/shadcn/LICENSE')
    }
  ]
}

function chromiumSection(electronVersion) {
  return `Electron ${electronVersion}, Chromium and their components
${RULE}

Renshi runs on Electron. Electron's license is in LICENSE.electron.txt and the licenses of Chromium and every
component it includes are in LICENSES.chromium.html, both installed with Renshi (next to its executable on Windows and
Linux, in Renshi.app/Contents/Resources on macOS).

Among them, FFmpeg is licensed under the GNU Lesser General Public License, version 2.1 or later, and installed as a
separate library (libffmpeg). Its source is Chromium's FFmpeg at the revision Electron ${electronVersion} pins:
https://github.com/electron/electron/blob/v${electronVersion}/DEPS (Chromium's version) and
https://chromium.googlesource.com/chromium/third_party/ffmpeg (FFmpeg's source as Chromium builds it).`
}

/**
 * Writes `<resourcesDir>/THIRD-PARTY-NOTICES.txt` for the app.asar in that folder. Returns the number of packages
 * listed.
 */
function writeThirdPartyNotices({ resourcesDir, projectDir, electronVersion }) {
  const packages = packagesIn(join(resourcesDir, 'app.asar'))
  const parts = [
    `Renshi third-party notices
${RULE}

Renshi is licensed under the Apache License 2.0 (LICENSE) by Neocap SRL (NOTICE). It includes the software below, each
under its own license. Their names and logos are their owners' trademarks.`,
    chromiumSection(electronVersion),
    `Material copied into Renshi's code\n${RULE}`,
    ...copiedMaterial(projectDir).map((m) => `--- ${m.what}\n\n${m.text}`),
    `Packages inside the app (${packages.length})\n${RULE}`,
    ...packages.map((p) =>
      [`--- ${p.key} (${p.license})`, ...p.texts.map((t) => (t.name ? `[${t.name}]\n\n${t.text}` : t.text))].join('\n\n')
    ),
    `The MIT permission notice\n${RULE}\n\n${MIT_TEXT}`
  ]
  writeFileSync(join(resourcesDir, 'THIRD-PARTY-NOTICES.txt'), `${parts.join('\n\n\n')}\n`)
  return packages.length
}

module.exports = { writeThirdPartyNotices }
