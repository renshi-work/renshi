import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../registrar'
import type { AskToolContext } from './context'

/**
 * `ask_user` for agents without a question tool of their own (Codex): the same card above the composer as Claude
 * Code's AskUserQuestion. Waits for the answer (the settings server's timeout is 900 s).
 */
export function registerAskTool(server: McpServer, ctx: AskToolContext) {
  const tool = toolRegistrar(server)
  const option = z.object({
    label: z.string().describe('What the user picks, 1 to 5 words'),
    description: z.string().optional().describe('What choosing it means')
  })

  tool(
    'ask_user',
    'Ask the user 1 to 4 questions when you need a decision only they can make (which account, which scope, which option), instead of guessing. Each question offers 2 to 4 options; the user can always type an answer of their own. Waits for the answers.',
    {
      questions: z
        .array(
          z.object({
            question: z.string().describe('The full question, ending with "?"'),
            header: z.string().max(12).optional().describe('A very short label for it, e.g. "Account"'),
            options: z.array(option).min(2).max(4),
            multiSelect: z.boolean().optional().describe('The user may pick several options')
          })
        )
        .min(1)
        .max(4)
    },
    async ({ questions }) => {
      const answers = await ctx.askQuestions(questions)
      if (!answers) return text('The user skipped your questions without answering. Carry on with your best judgment, and say what you assumed.')
      return text(questions.map((q, i) => `"${q.question}" = "${(answers[i] ?? []).join(', ') || '(no answer)'}"`).join('\n'))
    }
  )
}
