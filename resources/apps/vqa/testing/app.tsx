import { server, useData } from '@renshi/app'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@renshi/ui'
import type { Cases } from './types'

// `mcp.tests` in the pages: the tools of mcp/tests.ts, typed from the module.
declare module '@renshi/app-sdk' {
  interface AppMcpServers {
    tests: typeof import('./mcp/tests')
  }
}

/**
 * For now the tests as plain text: the screens (test cases, results, a failure) come next, built on `types.ts`, the
 * tools of `tools.ts` and the functions of server.ts.
 */
export default function Testing() {
  const { data, error } = useData<Cases>(() => server.cases(), [])
  if (error) return <Said title="Testing could not read the tests" text={error} />
  if (!data) return null
  if (data.state === 'none') return <Said title="No tests yet" text="This project has no Playwright config." />
  if (data.state === 'unlisted') return <Said title="Not listed yet" text={`The tests of ${data.config} have not been listed in this session.`} />
  return (
    <div className="flex flex-col gap-2 p-4 text-sm">
      {data.problem && <p className="text-destructive">{data.problem.headline}</p>}
      <p className="text-muted-foreground">
        {data.tests.length} test{data.tests.length === 1 ? '' : 's'} in {data.config}
      </p>
      <pre className="font-mono text-xs">{data.tests.map((t) => `${t.file}:${t.line}  ${[...t.describes, t.title].join(' › ')}`).join('\n')}</pre>
    </div>
  )
}

function Said({ title, text }: { title: string; text: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
