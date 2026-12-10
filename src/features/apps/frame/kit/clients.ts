import { kitPort } from './kit-port'

/**
 * `@/lib/clients` in the app's frame (main/frame-bundle.ts swaps it in): the kit's components call `window.api`'s
 * clients, which a frame has none of. Only what they call, over the port: a web link opens in the default browser
 * (ChatLink); the settings (use-settings, for a settings chip) are never read, so they stay Renshi's defaults.
 */

export const systemClient = {
  openExternal: async (url: string): Promise<void> => (await kitPort()).tell('openUrl', { url })
}

const never = new Promise<never>(() => {})

export const settingsClient = {
  get: (): Promise<never> => never,
  on: (): (() => void) => () => {},
  apply: (): Promise<never> => Promise.reject(new Error("An app's page cannot change Renshi's settings."))
}
