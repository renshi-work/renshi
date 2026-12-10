import type { Handlers } from '../../../shared/ipc-contract'
import type { OpenInApp } from '../../open-in/shared'
import type { LinksCalls } from '../shared'

/** What the IPC handlers need from the app: open-in's browser catalog (features/open-in/main) and the favicon finder. */
export interface LinksHandlersDeps {
  browsers(): Promise<OpenInApp[]>
  defaultBrowser(): Promise<string | null>
  openUrlIn(url: string, appId: string): Promise<void>
  favicon(url: string): Promise<string | null>
}

/** Main's side of `window.api.links`. */
export function linksHandlers(deps: LinksHandlersDeps): Handlers<LinksCalls> {
  return {
    browsers: () => deps.browsers(),
    defaultBrowser: () => deps.defaultBrowser(),
    openIn: (url, appId) => deps.openUrlIn(url, appId),
    favicon: (url) => deps.favicon(url)
  }
}
