import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import { anchorText } from './agent-text'
import type { AgentArtifactStore } from './store'

/** What the artifact tools act on: the chat's session's artifacts folder, records and comments. */
export interface AgentArtifactToolsContext {
  artifacts: AgentArtifactStore
}

/**
 * create_artifact: where the agent writes a new artifact. Its own registration because the tools that build apps
 * (check_app…, still core until apps moves) are listed right after it; the rest is `registerAgentArtifactTools`.
 * On the `qa` server of a chat whose profile has the artifact tools.
 */
export function registerCreateArtifactTool(server: McpServer, { artifacts }: AgentArtifactToolsContext) {
  toolRegistrar(server)(
    'create_artifact',
    'Get the path for a new artifact the user will read, edit and comment on in the app (a document: one markdown file; a file: one file of another type; a folder: any files). Then write it there with your file tools. Calling it again with the same name returns the same path.',
    {
      name: z.string().describe('Short file or folder name, e.g. "checkout-test-cases"; with its extension for a file ("prices.csv")'),
      type: z.enum(['document', 'file', 'folder']).optional().describe('document (default) = one .md file; file = one file of another type; folder = several files'),
      title: z.string().optional().describe('Title shown to the user, e.g. "Checkout test cases"'),
      description: z.string().optional().describe('One line on what it is')
    },
    async ({ name, type = 'document', title, description }) => {
      const path = artifacts.create(name, type, title, description)
      return text(type === 'folder' ? `Write the folder's files under ${path}/` : `Write the ${type === 'document' ? 'markdown document' : 'file'} to ${path}`)
    }
  )
}

/** The artifacts' titles and the user's comments on them: the agent lists and answers them, only the user resolves. */
export function registerAgentArtifactTools(server: McpServer, { artifacts }: AgentArtifactToolsContext) {
  const tool = toolRegistrar(server)

  tool(
    'set_artifact_title',
    'Set the title (and optionally the description) the user sees for an artifact in the artifacts folder.',
    {
      path: z.string().describe("The artifact's path, absolute or relative to the artifacts folder"),
      title: z.string(),
      description: z.string().optional()
    },
    async ({ path, title, description }) => {
      artifacts.setTitle(path, title, description)
      return text(`Title set: ${title}`)
    }
  )

  tool(
    'list_artifact_comments',
    "List the user's comments on your artifacts with their ids, status and replies.",
    {
      path: z.string().optional().describe('Only this artifact (absolute or relative to the artifacts folder)'),
      includeResolved: z.boolean().optional()
    },
    async ({ path, includeResolved }) => {
      const only = path ? artifacts.byPath(path).id : undefined
      const comments = artifacts.comments.filter((c) => (!only || c.artifactId === only) && (includeResolved || c.status !== 'resolved'))
      if (!comments.length) return text('No comments.')
      const lines = comments.map((c) => {
        const artifact = artifacts.list.find((a) => a.id === c.artifactId)
        const where = `${artifact ? artifacts.pathOf(artifact) : '?'}${c.file ? `/${c.file}` : ''}`
        const replies = c.replies.map((r) => `\n  - ${r.author === 'agent' ? 'You' : 'User'}: ${r.body}`).join('')
        return `- ${c.id} [${c.status}${c.outdated ? ', outdated' : ''}] ${where}, on ${anchorText(c.anchor)}: ${c.body}${replies}`
      })
      return text(lines.join('\n'))
    }
  )

  tool(
    'reply_to_comment',
    "Answer one of the user's comments on an artifact: what you changed, or a question. Only the user resolves comments, after reviewing your reply.",
    { id: z.string().describe('The comment id, e.g. "c-3f9a2b1c"'), text: z.string() },
    async ({ id, text: body }) => {
      artifacts.reply(id, body, 'agent')
      return text(`Replied to ${id}.`)
    }
  )
}
