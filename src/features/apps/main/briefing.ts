import { serverTitle, type AppInstallation } from '../shared'
import type { ChatConnector } from './connector/agent-connectors'
import { holderManifest, installationLabel } from './keys/holders'

/** The longest `about` of a server. */
const MAX_ABOUT = 300

/** What an app says one of its servers is for, marked as the app's words. */
const aboutOf = ({ about }: Pick<ChatConnector, 'about'>) => {
  const words = about?.replace(/[\s"]+/g, ' ').trim().slice(0, MAX_ABOUT)
  return words ? ` The app says of it: "${words}"` : ''
}

/** The briefing's lines on the apps' servers a chat gets (`chatConnectors`, its "Other tools" section): one per server. */
export function connectorBriefing(connectors: Pick<ChatConnector, 'name' | 'label' | 'app' | 'building' | 'about' | 'inApp'>[]): string {
  const asks = 'Renshi asks the user before the tools that need it, so do not ask again in the chat.'
  return connectors
    .map((c) => {
      const what = c.inApp ? `has the tools of ${serverTitle(c)}` : `is the connector of ${serverTitle(c)}`
      return c.building
        ? `- The "${c.name}" server ${what}, the app you are building in this session: use its tools only to try what the user asked, never to change their data on your own. ${asks}${aboutOf(c)}\n`
        : c.inApp
          ? `- The "${c.name}" server ${what}, an app the user installed in Renshi: the user sees what its tools do in that app. ${asks}${aboutOf(c)}\n`
          : `- The "${c.name}" server ${what}, an app the user installed in Renshi: use it for that service. ${asks}${aboutOf(c)}\n`
    })
    .join('')
}

/** What a manifest may put in the briefing, or in a tool's answer: an app someone shared wrote it, and the agent reads this as Renshi's words. */
export const MAX_PAGES = 10
export const MAX_PAGE_NAME = 40
export const MAX_PAGE_PATH = 120

/**
 * The briefing's line on the items the installed apps can show (`renshi.pages`, its "Other tools" section), for every
 * chat with a profile, whichever connector its agent uses for the service; '' when no installed app declares any. It
 * changes only with the installations and their manifests: an agent is told of a change with the next message (docs/adr/0010).
 */
export function appPagesBriefing(installed: AppInstallation[]): string {
  const apps = installed.flatMap((found) => {
    const pages = (holderManifest(found.id)?.pages ?? []).filter(({ path }) => path.length <= MAX_PAGE_PATH && !/\s/.test(path)).slice(0, MAX_PAGES)
    return pages.length ? [`${installationLabel(found)}: ${pages.map((page) => `${page.name.replace(/\s+/g, ' ').trim().slice(0, MAX_PAGE_NAME)} (${page.path})`).join(', ')}`] : []
  })
  if (!apps.length) return ''
  return `- Apps the user installed in Renshi show these items (${apps.join('; ')}). When you name one, give its web link: a click on it opens the item in the app, beside this chat. When the user asks to see one, open_app_page (on the "settings" server) shows it; when they say "this one" or "this ticket", current_app_page says which is on screen.\n`
}
