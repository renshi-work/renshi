import { AlarmClockIcon, FlaskConicalIcon, GitPullRequestIcon, ListTodoIcon, PackageIcon, type LucideIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { routinesHost } from './host'

const EXAMPLES: { icon: LucideIcon; text: string }[] = [
  { icon: ListTodoIcon, text: 'Every weekday at 9, summarize the new tickets' },
  { icon: FlaskConicalIcon, text: 'Run the test suite every night at 2 and tell me if something broke' },
  { icon: GitPullRequestIcon, text: 'Review the open pull requests every day at 5' },
  { icon: PackageIcon, text: 'Update the dependencies on Mondays' }
]

/** No routine yet: how one is made, with sentences that each open New session with them in the box. */
export function RoutinesFirstUse() {
  return (
    <Empty className="gap-5 pb-20">
      <EmptyHeader className="max-w-md">
        <EmptyMedia variant="icon" className="size-10 [&_svg:not([class*='size-'])]:size-5">
          <AlarmClockIcon />
        </EmptyMedia>
        <EmptyTitle size="md">No routine yet</EmptyTitle>
        <EmptyDescription>Ask the agent, in any chat, to do something later or again and again. For example:</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="max-w-130 items-stretch gap-2">
        {EXAMPLES.map(({ icon: Icon, text }) => (
          // eslint-disable-next-line shadcn/no-restyle -- a whole sentence as a button, on up to two lines: only here
          <Button key={text} variant="outline" className="h-auto min-h-11 justify-start gap-3 px-3.5 py-2.5 text-left font-normal whitespace-normal" onClick={() => routinesHost().newSession(text)}>
            <Icon className="text-muted-foreground" />“{text}”
          </Button>
        ))}
      </EmptyContent>
    </Empty>
  )
}
