import type { ChatConnector } from './connector/agent-connectors'

/** The briefing's lines on the apps' connectors a chat gets (`chatConnectors`, its "Other tools" section): one per connector. */
export function connectorBriefing(connectors: Pick<ChatConnector, 'name' | 'label' | 'building'>[]): string {
  return connectors
    .map((c) =>
      c.building
        ? `- The "${c.name}" server is the connector of ${c.label}, the app you are building in this session: use its tools only to try what the user asked, never to change their data on your own. Renshi asks the user before the tools that need it, so do not ask again in the chat.\n`
        : `- The "${c.name}" server is the connector of ${c.label}, an app the user installed in Renshi: use it for that service. Renshi asks the user before the tools that need it, so do not ask again in the chat.\n`
    )
    .join('')
}
