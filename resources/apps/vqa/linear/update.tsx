import { useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle, AppToolbar, AppToolbarSpacer, Badge, Button, ItemGroup, MarkdownContent, Progress, Separator, Skeleton, ViewLayout, ViewLayoutContent, ViewLayoutMain } from '@renshi/ui'
import { openUrl, setTitle, useQuery } from '@renshi/app'
import { format, formatDistanceToNow, parseISO } from 'date-fns'
import { ExternalLinkIcon } from 'lucide-react'
import { loadUpdate, withFiles, type ProjectUpdate } from './data'
import { CommentCard, UserAvatar } from './parts'

const HEALTH = {
  onTrack: { label: 'On track', variant: 'success' },
  atRisk: { label: 'At risk', variant: 'warning' },
  offTrack: { label: 'Off track', variant: 'destructive' }
} as const

/** `/updates/:id`: a project update, what its notification opens. `?comment=` marks one of its comments. */
export function UpdatePage() {
  const { id = '' } = useParams()
  const marked = useSearchParams()[0].get('comment')
  const { data, error } = useQuery(async () => ({ id, update: await loadUpdate(id) }), [id, marked])
  const answer = data?.id === id ? data : undefined
  const update = answer?.update
  const name = update?.project.name

  useEffect(() => {
    setTitle(name ? `${name} update` : 'Project update')
  }, [name])

  // "This item can't be opened", over the page.
  if (answer && !update && !error) throw new Response(null, { status: 404 })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar>
        <span className="truncate text-sm text-muted-foreground">Project update</span>
        <AppToolbarSpacer />
        {update && (
          <Button size="sm" variant="ghost" onClick={() => openUrl(update.url)}>
            <ExternalLinkIcon data-icon="inline-start" />
            Open in Linear
          </Button>
        )}
      </AppToolbar>
      <ViewLayout className="min-h-0 flex-1">
        <ViewLayoutMain>
          <ViewLayoutContent>
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
              {error ? (
                <Alert variant="destructive">
                  <AlertTitle>Could not load the update</AlertTitle>
                  <AlertDescription>{String(error)}</AlertDescription>
                </Alert>
              ) : update ? (
                <Update update={update} marked={marked} />
              ) : (
                <>
                  <Skeleton className="h-7 w-1/2" />
                  <Skeleton className="h-40 w-full" />
                </>
              )}
            </div>
          </ViewLayoutContent>
        </ViewLayoutMain>
      </ViewLayout>
    </div>
  )
}

function Update({ update, marked }: { update: ProjectUpdate; marked: string | null }) {
  const { project } = update
  const health = HEALTH[update.health]
  const done = Math.floor(project.progress * 100)
  return (
    <>
      <div className="flex flex-col gap-3">
        <h1 className="text-base font-semibold">{project.name}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {health && <Badge variant={health.variant}>{health.label}</Badge>}
          <UserAvatar user={update.user} />
          <span>
            {update.user?.name ?? 'Someone'} · {formatDistanceToNow(new Date(update.createdAt), { addSuffix: true })}
          </span>
        </div>
      </div>
      <div className="text-sm">
        <MarkdownContent text={withFiles(update.body)} />
      </div>
      <div className="flex flex-col gap-2 text-xs text-muted-foreground">
        <Progress value={done} aria-label="Project progress" />
        <div className="flex justify-between gap-2 tabular-nums">
          <span>{done}% done</span>
          {project.targetDate && <span>Target {format(parseISO(project.targetDate), 'MMM d, yyyy')}</span>}
        </div>
      </div>
      {update.comments.length > 0 && (
        <>
          <Separator />
          <ItemGroup className="gap-2">
            {update.comments.map((c) => (
              <CommentCard key={c.id} comment={c} marked={c.id === marked} />
            ))}
          </ItemGroup>
        </>
      )}
    </>
  )
}
