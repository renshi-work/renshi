import { join, win32 } from 'node:path'
import type { ChromiumBrowser } from '../../../shared'
import type { ReaderOs } from './options'

/**
 * Where each Chromium browser keeps its user data folder (`Local State` and one folder per profile), per OS. A browser
 * missing from an OS's table isn't made for it (Arc and Dia: macOS only).
 */

const MAC: Record<ChromiumBrowser, string> = {
  chrome: 'Google/Chrome',
  brave: 'BraveSoftware/Brave-Browser',
  edge: 'Microsoft Edge',
  arc: 'Arc/User Data',
  dia: 'Dia/User Data',
  vivaldi: 'Vivaldi',
  helium: 'net.imput.helium',
  chromium: 'Chromium'
}

const LINUX: Partial<Record<ChromiumBrowser, string>> = {
  chrome: 'google-chrome',
  brave: 'BraveSoftware/Brave-Browser',
  edge: 'microsoft-edge',
  vivaldi: 'vivaldi',
  helium: 'net.imput.helium',
  chromium: 'chromium'
}

const WINDOWS: Partial<Record<ChromiumBrowser, string>> = {
  chrome: 'Google\\Chrome\\User Data',
  brave: 'BraveSoftware\\Brave-Browser\\User Data',
  edge: 'Microsoft\\Edge\\User Data',
  vivaldi: 'Vivaldi\\User Data',
  chromium: 'Chromium\\User Data'
}

export function userDataRoots(os: ReaderOs, home: string, env: NodeJS.ProcessEnv): Partial<Record<ChromiumBrowser, string>> {
  const under = (base: string, table: Partial<Record<ChromiumBrowser, string>>, joiner: (...parts: string[]) => string) =>
    Object.fromEntries(Object.entries(table).map(([browser, rel]) => [browser, joiner(base, rel)])) as Partial<Record<ChromiumBrowser, string>>
  if (os === 'mac') return under(join(home, 'Library', 'Application Support'), MAC, join)
  if (os === 'linux') return under(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), LINUX, join)
  return under(env.LOCALAPPDATA?.trim() || win32.join(home, 'AppData', 'Local'), WINDOWS, win32.join)
}
