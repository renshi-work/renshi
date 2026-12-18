import { useEffect, useReducer, useState, type ReactNode } from 'react'
import { ChevronRightIcon, FileTextIcon, FolderOpenIcon, LockIcon, RefreshCwIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { ContextChange, ContextSkill, ContextVariable, SessionContext } from '../../../shared/core/context'
import { variableSourceLabel } from '../../../shared/variables'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Spinner } from '@renshi/design/components/spinner'
import { MarkdownContent } from '@/components/MarkdownContent'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { projectFilesClient } from '../../../features/project-files/renderer'
import { chatsClient } from '@/lib/clients'
import { agentList } from '../../../features/agents/shared'
import { contextFooter, pendingTitle } from './context-text'

/**
 * What the chat's agent knows from the app on top of the repository's own instructions (docs/adr/0010): the changes that
 * go with the next message, the briefing, the variables (secret values withheld), the skills (kept outside the folder, in
 * Renshi's data), and the files of the `.context` folder. Read again when main says it changed and when settings change;
 * what is shown stays until the new answer is there, and only the last read's answer counts.
 */
export function ContextPanel({
  sessionId,
  chatId,
  briefingFile,
  contextDir,
  onOpenFile
}: {
  sessionId: string
  /** The chat whose briefing is shown. */
  chatId: ChatId
  /** Its briefing's file in the context folder (`chat-<slot>.md`). */
  briefingFile: string
  /** The session's context folder, relative to its folder (`sessionContextDir`). */
  contextDir: string
  onOpenFile: (path: string) => void
}) {
  const settings = useSettings()
  const [context, setContext] = useState<SessionContext | null>(null)
  const [error, setError] = useState('')
  const [refreshes, refresh] = useReducer((n: number) => n + 1, 0)
  const [showBriefing, setShowBriefing] = useState(true)

  // Before the read below, so nothing that changes meanwhile is missed.
  useEffect(() => chatsClient.on('context', (e) => e.chatId === chatId && refresh()), [chatId])

  useEffect(() => {
    let cancelled = false
    chatsClient.context(chatId).then(
      (c) => {
        if (cancelled) return
        setContext(c)
        setError('')
      },
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [chatId, settings, refreshes])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b py-1.5 pr-2 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={context?.dir}>
          .context
        </span>
        <Button variant="ghost" size="icon-xs" title="Read again" aria-label="Read again" onClick={refresh}>
          <RefreshCwIcon />
        </Button>
        {/* The folder only exists once an agent started in this session. */}
        <Button
          variant="ghost"
          size="xs"
          disabled={!context?.files.length}
          onClick={() => projectFilesClient.open(sessionId, contextDir).catch((err) => setError(errorMessage(err)))}
        >
          <FolderOpenIcon data-icon="inline-start" />
          {SHOW_IN_FOLDER}
        </Button>
      </div>
      {error ? (
        <p className="p-4 text-xs text-destructive">{error}</p>
      ) : !context ? (
        <div className="m-auto">
          <Spinner />
        </div>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-5 p-4">
            <PendingChanges title={pendingTitle(context)} changes={context.pending} />

            <Collapsible open={showBriefing} onOpenChange={setShowBriefing} className="flex flex-col gap-2">
              <CollapsibleTrigger asChild>
                <button type="button" className="flex items-center gap-1.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground">
                  <ChevronRightIcon className={cn('size-3.5 transition-transform', showBriefing && 'rotate-90')} />
                  Briefing
                  <span className="font-mono font-normal">{briefingFile}</span>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="rounded-lg border bg-card px-4 py-3">
                  {context.briefing ? (
                    <MarkdownContent text={context.briefing} />
                  ) : (
                    <p className="text-sm text-muted-foreground">None: this chat runs without a profile, so {agentList()} gets no instructions or tools from Renshi.</p>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>

            <Section title="Variables" count={context.variables.length} empty="None. Add some in Settings → Environment or in the project’s settings.">
              {context.variables.map((v) => (
                <VariableRow key={`${v.source}/${v.key}`} variable={v} />
              ))}
            </Section>

            <Section title="Skills" count={context.skills.length} empty="None apply to this project. Add some in Settings → Skills.">
              {context.skills.map((s) => (
                <SkillRow key={s.id} skill={s} />
              ))}
            </Section>

            <Section
              title="Files"
              count={context.files.length}
              empty="Empty. Notes you or the agent put here stay with the session."
              hint="The briefing and variables are written here too; anything else in the folder is yours and is kept."
            >
              {context.files.map((path) => (
                <button
                  key={path}
                  type="button"
                  onClick={() => onOpenFile(path)}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                >
                  <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-mono text-xs">{path.replace(/^\.context\//, '')}</span>
                </button>
              ))}
            </Section>
          </div>
        </ScrollArea>
      )}
      {context && <p className="border-t px-3 py-2 text-xs text-muted-foreground">{contextFooter(context)}</p>}
    </div>
  )
}

/** What the agent does not know yet. The status stays mounted (it takes no room empty), so a screen reader says the heading when it comes. */
function PendingChanges({ title, changes }: { title: string; changes: ContextChange[] }) {
  return (
    <section className={cn('flex flex-col gap-2', !title && 'sr-only')}>
      <div role="status">{title && <h3 className="text-xs font-medium">{title}</h3>}</div>
      {title && (
        <ul aria-label={title} className="flex flex-col rounded-lg border bg-card">
          {changes.map((change, i) => (
            <li key={i} className="flex items-center gap-3 border-b px-3 py-2 text-xs last:border-b-0">
              <span className="max-w-3/5 shrink-0 truncate" title={change.label}>
                {change.label}
              </span>
              {change.detail && (
                <span className="min-w-0 flex-1 truncate text-right text-muted-foreground" title={change.detail}>
                  {change.detail}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Section({
  title,
  count,
  empty,
  hint,
  children
}: {
  title: string
  count: number
  empty: string
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {title}
        {count > 0 && <Badge variant="secondary">{count}</Badge>}
      </h3>
      {count === 0 ? <p className="text-xs text-muted-foreground">{empty}</p> : <div className="flex flex-col rounded-lg border">{children}</div>}
      {hint && count > 0 && <p className="text-xs text-muted-foreground">{hint}</p>}
    </section>
  )
}

function VariableRow({ variable }: { variable: ContextVariable }) {
  return (
    <div className="flex flex-col gap-0.5 border-b px-3 py-2 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium">{variable.key}</span>
        <Badge variant="outline">{variableSourceLabel(variable.source)}</Badge>
        {variable.secret ? (
          <Badge variant="secondary" title="The agent gets the name, not the value">
            <LockIcon />
            Secret
          </Badge>
        ) : (
          <span className="max-w-48 truncate font-mono text-xs text-muted-foreground" title={variable.value}>
            {variable.value}
          </span>
        )}
      </div>
      {variable.description && <p className="text-xs text-muted-foreground">{variable.description}</p>}
    </div>
  )
}

function SkillRow({ skill }: { skill: ContextSkill }) {
  return (
    <div className="flex flex-col gap-0.5 border-b px-3 py-2 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium">{skill.name}</span>
        {skill.missing.length > 0 && (
          <Badge variant="warning" title={`Not set for this project: ${skill.missing.join(', ')}`}>
            {skill.missing.length} {skill.missing.length === 1 ? 'value' : 'values'} not set
          </Badge>
        )}
        <Badge variant="outline">
          <span className="font-mono">{skill.invoke}</span>
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground">{skill.description}</p>
    </div>
  )
}
