/**
 * Running a Windows batch file (`.cmd` / `.bat`) through cmd.exe with every argument kept whole, for `spawnable`.
 *
 * Adapted from cross-spawn 8.0.0 (`src/parse.js`, `src/util/escape.js`, `src/util/validate.js`), which no longer
 * exports its parser. cross-spawn is MIT licensed:
 *
 *   Copyright (c) 2018-2026 Made With MOXY Lda <hello@moxy.studio>
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 *   documentation files (the "Software"), to deal in the Software without restriction, including without limitation
 *   the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
 *   to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 *   the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
 *   THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
 *   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
 *   IN THE SOFTWARE.
 */

import { win32 } from 'node:path'

/** The same error Node throws for a value it refuses (a NUL byte in an argument). */
function invalid(message: string): TypeError {
  return Object.assign(new TypeError(message), { code: 'ERR_INVALID_ARG_VALUE' })
}

/**
 * A batch file's own path is parsed again by the file (`call "%~dp0other.bat"`), where `%` would expand and `^` be
 * dropped; quotes would only be an attempt at quoting it; Windows strips a trailing dot or space, so cmd.exe would run
 * another name than the one checked; and cmd.exe ends the line at a line break.
 */
function assertValidCommand(command: string): void {
  if (/[\r\n]/.test(command)) throw invalid('The command cannot contain line breaks on Windows')
  if (command.includes('"')) throw invalid('The command cannot contain double quotes on Windows, pass its path without quotes')
  if (/[\^%]/.test(command)) throw invalid('The command and the file it resolves to cannot contain ^ or % on Windows')
  if (/[.\s]$/.test(command)) throw invalid('The command cannot end with a dot or whitespace on Windows')
}

/** `%VAR%` expands even inside quotes or after `^`: `%cd:~,%` (an empty part of `%cd%`) breaks the name. */
const escapePercent = (arg: string) => arg.replace(/%/g, '%%cd:~,%')

/**
 * Quoted so programs following the Microsoft C runtime rules read it back verbatim (backslashes are special only before
 * a quote), quotes doubled so cmd.exe's quoting stays balanced in both of a batch file's parses (the approach Rust took
 * after BatBadBut, CVE-2024-24576), so meta characters stay literal without `^`.
 */
function batchArgument(arg: string): string {
  if (/[\r\n]/.test(arg)) throw invalid('Arguments cannot contain line breaks when executed through cmd.exe')
  let quoted = '"'
  let backslashes = 0
  for (const char of arg) {
    if (char === '\\') {
      backslashes += 1
      continue
    }
    quoted += char === '"' ? '\\'.repeat(backslashes * 2) + '""' : '\\'.repeat(backslashes) + char
    backslashes = 0
  }
  return escapePercent(`${quoted}${'\\'.repeat(backslashes * 2)}"`)
}

/**
 * What to spawn, with `windowsVerbatimArguments`, to run the batch file `file` with `args`: `cmd.exe /d /q /e:on /v:off
 * /s /c "…"` (no AutoRun, echo off, extensions on for the `%cd:~,%` trick, delayed expansion off so `!X!` stays as
 * typed). Throws a TypeError for what cmd.exe cannot be made to read back as given.
 */
export function batchSpawn(file: string, args: readonly string[]): { command: string; args: string[] } {
  assertValidCommand(file)
  const line = [`"${win32.normalize(file)}"`, ...args.map(batchArgument)].join(' ')
  return { command: process.env.comspec || 'cmd.exe', args: ['/d', '/q', '/e:on', '/v:off', '/s', '/c', `"${line}"`] }
}
