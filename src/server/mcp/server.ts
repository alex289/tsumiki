import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { Database } from '../auth/registration'
import { runTool, tools, type Agent, type Tool } from '../domain/agents'
import { WorkspaceError } from '../domain/workspaces'

export function serveTools(request: Request, db: Database, agent: Agent) {
  return createMcpHandler(
    () => {
      const server = new McpServer({ name: 'tsumiki', version: '1.0.0' })
      for (const name of Object.keys(tools) as Tool[]) {
        const [description, scope, inputSchema] = tools[name]
        if (!agent.scopes.includes(scope)) continue
        server.registerTool(
          name,
          { description, inputSchema, annotations: { readOnlyHint: scope === 'read' } },
          async (input: unknown) => {
            try {
              const data = runTool(db, agent, name, input)
              return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] }
            } catch (error) {
              const text =
                error instanceof WorkspaceError
                  ? error.message
                  : error instanceof z.ZodError
                    ? 'Invalid fields. Check the tool schema.'
                    : 'Could not complete the action.'
              return { isError: true, content: [{ type: 'text' as const, text }] }
            }
          },
        )
      }
      return server
    },
    { legacy: 'stateless' },
  ).fetch(request)
}
