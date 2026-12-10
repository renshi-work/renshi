import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { z } from 'zod'
import { errorMessage } from '../../shared/core/errors'

export type ToolResult = { content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>; isError?: boolean }

export const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] })

/** Registers tools whose errors come back to the agent as text instead of failing the call. */
export function toolRegistrar(server: McpServer) {
  return <S extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: S,
    handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>
  ) => {
    const call = async (args: z.infer<z.ZodObject<S>>): Promise<ToolResult> => {
      try {
        return await handler(args)
      } catch (err) {
        return { content: [{ type: 'text', text: `Error: ${errorMessage(err)}` }], isError: true }
      }
    }
    // The SDK types the callback from the schema through generics TypeScript cannot follow here.
    server.registerTool(name, { description, inputSchema }, call as unknown as Parameters<McpServer['registerTool']>[2])
  }
}

