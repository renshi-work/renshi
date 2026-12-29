/**
 * Electron's default user agent minus its `Electron/<ver>` and `<app name>/<ver>` tokens, so pages see plain Chrome.
 * Teams sends a UA with `Electron/` to its desktop client's tab host (a 404, drawn white); Google sign-in refuses it.
 */
export function chromeUserAgent(userAgent: string, appName: string): string {
  const names = ['Electron', appName.trim()].filter(Boolean).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return userAgent.replace(new RegExp(` (?:${names.join('|')})/\\S+`, 'g'), '')
}
