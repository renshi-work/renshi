import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import { anchorBrief } from '../../files/main'
import type { PageComment } from '../../files/shared'
import { errorMessage } from '../../../shared/core/errors'
import type { AgentArtifactStore } from './store'

/** What the artifact tools act on: the chat's session's artifacts folder, records and comments. */
export interface AgentArtifactToolsContext {
  artifacts: AgentArtifactStore
  /** The comments on the session's project files. */
  files: OtherComments
}

/** The user's comments on something that is not an artifact, answered through the same tools (the project files', given by core: a feature never reaches another's). */
export interface OtherComments {
  /** Each with the file's absolute path, `gone`: it is not there now. `path` (absolute or relative to the session's folder): that file's only, undefined when it knows no such file. */
  located(path?: string): { comment: PageComment; path: string; gone: boolean }[] | undefined
  has(id: string): boolean
  /** The agent's reply. */
  reply(id: string, body: string): void
}

/**
 * create_artifact: where the agent writes a new artifact. Its own registration because the tools that build apps
 * (check_app…, still core until apps moves) are listed right after it; the rest is `registerAgentArtifactTools`.
 * On the `qa` server of a chat whose profile has the artifact tools.
 */
export function registerCreateArtifactTool(server: McpServer, { artifacts }: Pick<AgentArtifactToolsContext, 'artifacts'>) {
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

/** The artifacts' titles, and the user's comments on them and on project files: the agent lists and answers them, only the user resolves. */
export function registerAgentArtifactTools(server: McpServer, { artifacts, files }: AgentArtifactToolsContext) {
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
    "List the user's comments on your artifacts and on files of the project, with their ids, status and replies.",
    {
      path: z.string().optional().describe('Only this artifact (absolute or relative to the artifacts folder) or file of the project (absolute or relative to your working folder)'),
      includeResolved: z.boolean().optional()
    },
    async ({ path, includeResolved }) => {
      const onFiles = files.located(path)
      // A relative path may name an artifact and a project file: the comments on both, each with where it is.
      let only: string | undefined
      try {
        only = path && artifacts.byPath(path).id
      } catch (err) {
        if (!onFiles) throw new Error(`${errorMessage(err)} No file of the project is there either.`, { cause: err })
      }
      const onArtifacts = artifacts.comments
        .filter((c) => !path || c.artifactId === only)
        .map((c) => {
          const artifact = artifacts.list.find((a) => a.id === c.artifactId)
          return { comment: c as PageComment, path: `${artifact ? artifacts.pathOf(artifact) : '?'}${c.file ? `/${c.file}` : ''}`, gone: false }
        })
      const comments = [...onArtifacts, ...(onFiles ?? [])].filter(({ comment }) => includeResolved || comment.status !== 'resolved')
      if (!comments.length) return text('No comments.')
      const lines = comments.map(({ comment: c, path: where, gone }) => {
        const replies = c.replies.map((r) => `\n  - ${r.author === 'agent' ? 'You' : 'User'}: ${r.body}`).join('')
        return `- ${c.id} [${c.status}${c.outdated ? ', outdated' : ''}${gone ? ', the file is not there now' : ''}] ${where}, on ${anchorBrief(c.anchor)}: ${c.body}${replies}`
      })
      return text(lines.join('\n'))
    }
  )

  tool(
    'reply_to_comment',
    "Answer one of the user's comments on an artifact or a file of the project: what you changed, or a question. Only the user resolves comments, after reviewing your reply.",
    { id: z.string().describe('The comment id, e.g. "c-3f9a2b1c"'), text: z.string() },
    async ({ id, text: body }) => {
      if (files.has(id)) files.reply(id, body)
      else artifacts.threads.reply(id, body, 'agent')
      return text(`Replied to ${id}.`)
    }
  )
}
