import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The variables the tests read (`process.env.NAME`, `process.env['NAME']`, `const { NAME } = process.env`). */
export function variablesIn(code: string): string[] {
  const names = new Set<string>()
  for (const [, dot, bracket] of code.matchAll(/\bprocess\.env(?:\.([A-Za-z_]\w*)|\[\s*['"`]([A-Za-z_]\w*)['"`]\s*\])/g)) names.add(dot ?? bracket)
  for (const [, inside] of code.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*[.[])/g)) {
    for (const part of inside.split(',')) {
      const name = /^\s*([A-Za-z_]\w*)\s*(?:[:=]|$)/.exec(part)?.[1]
      if (name) names.add(name)
    }
  }
  return [...names]
}

const CODE = /\.[cm]?[jt]sx?$/
const MAX_FILES = 2000

/** The variables of the config, of the test files and of every file under the tests' folders (page objects, fixtures), in order. */
export function variablesOf(folder: string, config: string, testDirs: string[], testFiles: string[]): string[] {
  const files: string[] = [config, ...testFiles]
  const walk = (dir: string) => {
    let entries
    try {
      entries = readdirSync(join(folder, dir), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (files.length >= MAX_FILES) return
      const path = dir ? `${dir}/${e.name}` : e.name
      if (e.isFile() && CODE.test(e.name)) files.push(path)
      else if (e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.')) walk(path)
    }
  }
  // When the tests' folder is the whole project, the rest of it is the app's own code.
  for (const dir of testDirs) if (dir && !dir.startsWith('..')) walk(dir)
  const names = new Set<string>()
  for (const file of new Set(files)) {
    try {
      for (const name of variablesIn(readFileSync(join(folder, file), 'utf8'))) names.add(name)
    } catch {
      /* gone since */
    }
  }
  return [...names].sort()
}
