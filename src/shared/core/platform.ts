/**
 * The OS the app runs on, readable from both sides: the main process has `process.platform`,
 * the sandboxed renderer only its user agent.
 */
const nodePlatform = (globalThis as { process?: { platform?: string } }).process?.platform
const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent

export const IS_MAC = nodePlatform ? nodePlatform === 'darwin' : userAgent.includes('Mac')
export const IS_WINDOWS = nodePlatform ? nodePlatform === 'win32' : userAgent.includes('Windows')
