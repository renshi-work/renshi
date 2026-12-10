import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import type { ChatId } from '../../../shared/core/ids'
import { downloadResult, downloadsMarkdown } from './agent-text'
import type { SessionDownloads } from './session-downloads'

/** What the download tools act on: the chat's session's downloads, for that chat. */
export interface DownloadToolsContext {
  downloads: SessionDownloads
  chatId: ChatId
  /** Aborted when the agent's call is. */
  signal: AbortSignal
}

/** `list_downloads` and `wait_for_download`, on the `qa` server of a chat whose profile has the browser tools. */
export function registerDownloadTools(server: McpServer, { downloads, chatId, signal }: DownloadToolsContext) {
  const tool = toolRegistrar(server)

  tool(
    'list_downloads',
    'List the files downloaded in the browser during this session (by you or the user), newest first, with their paths.',
    {},
    async () => text(downloadsMarkdown(downloads.list()))
  )

  tool(
    'wait_for_download',
    'Wait for the file a browser action just started downloading (an export, a "Download" button, a file URL) and return its path once it finished. Returns at once if a download started in the last few seconds and already finished.',
    {
      name: z.string().optional().describe('Part of the expected file name, e.g. ".csv" or "invoice"'),
      timeoutSeconds: z.number().int().min(1).max(120).optional().describe('How long to wait, 30 s by default')
    },
    async ({ name, timeoutSeconds = 30 }) => text(downloadResult(await downloads.wait(chatId, name, timeoutSeconds * 1000, signal), timeoutSeconds))
  )
}
