/**
 * Chromium's own debugging endpoints: any of these on Renshi's command line opens the app window, the session browsers
 * and the identities' cookies to every local process. Renshi needs none (Playwright goes through `CdpBridge`).
 */
export const DEBUGGING_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address', 'remote-allow-origins']

/**
 * Switches that open what Renshi's pages and requests do to whoever launched it: same-origin and mixed-content rules off,
 * every request through another proxy or resolver, any certificate accepted, TLS keys or the network log written to a
 * file, V8's own flags. Renshi passes none, and neither do its installers' launchers; the system's proxy settings still
 * apply without them.
 */
export const WEAKENING_SWITCHES = [
  'disable-web-security',
  'allow-running-insecure-content',
  'unsafely-treat-insecure-origin-as-secure',
  'disable-site-isolation-trials',
  'proxy-server',
  'proxy-pac-url',
  'proxy-bypass-list',
  'host-rules',
  'host-resolver-rules',
  'ignore-certificate-errors',
  'ignore-certificate-errors-spki-list',
  'allow-insecure-localhost',
  'ssl-key-log-file',
  'log-net-log',
  'net-log-capture-mode',
  'js-flags'
]

/**
 * The sandbox's switches. Kept on Linux: electron-builder's AppImage passes `--no-sandbox` (its desktop entry, and its
 * AppRun when `unshare -Ur` fails: no unprivileged user namespaces, as under Ubuntu 24.04's AppArmor), and Chromium
 * cannot start there without it nor a SUID `chrome-sandbox` (the deb sets one when user namespaces are missing).
 */
export const SANDBOX_SWITCHES = ['no-sandbox', 'disable-gpu-sandbox', 'disable-setuid-sandbox', 'disable-seccomp-filter-sandbox', 'no-zygote']

/**
 * The switches to remove before `ready`: those given, in a packaged build (`keepSandbox` on Linux). An unpackaged one
 * keeps them, since `pnpm smoke` (Playwright's `_electron.launch`) passes `--remote-debugging-port=0` itself. `--inspect`
 * is the packaged binary's fuse (`electronFuses` in `electron-builder.yml`).
 */
export function scrubSwitches(isPackaged: boolean, has: (name: string) => boolean, keepSandbox: boolean): string[] {
  if (!isPackaged) return []
  return [...DEBUGGING_SWITCHES, ...WEAKENING_SWITCHES, ...(keepSandbox ? [] : SANDBOX_SWITCHES)].filter(has)
}
