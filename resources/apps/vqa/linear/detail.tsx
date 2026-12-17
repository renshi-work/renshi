import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppToolbar,
  AppToolbarSpacer,
  Badge,
  Button,
  ButtonGroup,
  Calendar,
  cn,
  ItemGroup,
  MarkdownContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
  Skeleton,
  Spinner,
  Textarea,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  ViewLayout,
  ViewLayoutContent,
  ViewLayoutMain,
  ViewLayoutSection,
  ViewLayoutSidebar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@renshi/ui'
import { AttachToChatMenuItem, draggable, openUrl, setTitle, startSession, useCommands, useEmbedded, useQuery } from '@renshi/app'
import { format, formatDistanceToNow } from 'date-fns'
import { BoxIcon, CalendarIcon, ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon, LinkIcon, MoreHorizontalIcon, PlayIcon, PlusIcon, TriangleIcon } from 'lucide-react'
import { addComment, commentItem, issueItem, knowFiles, loadIssue, PRIORITIES, withFiles, type Change, type Issue, type IssueDetail, type IssueInput, type Meta } from './data'
import { kindCommands, listOrder, type IssueLinkState } from './listing'
import { issueOptions, kindInput, kindValue, KIND_PLACEHOLDER, type Kind } from './options'
import { CommentCard, Picker, PriorityIcon, StateIcon, UserAvatar } from './parts'
import { SessionsSection } from './sessions'
import { useShared } from './shell'

/**
 * `/issues/:key` (`ENG-123`): one issue. Previous / next step through the list it was opened from
 * (the link's history state carries that list's query); opened at its path alone, through the
 * default list. Esc goes back. `?comment=<id>` / `?activity=<id>` (a notification) marks that line.
 */
export function IssuePage() {
  const { key = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const state = location.state as IssueLinkState
  const embedded = useEmbedded()
  const [search] = useSearchParams()
  const marked = search.get('comment') ?? search.get('activity')
  const { meta, all, params, folded, patches, save, setFocusId } = useShared()
  const [menu, setMenu] = useState<Kind | null>(null)
  // Linear takes an identifier where it takes an id. The key it was loaded for tells a stale answer from this page's.
  // Kept for the installation's other pages (a view in a session shows it at once), asked again each time.
  const { data, error, loading, reload } = useQuery(async () => ({ key, issue: await loadIssue(key) }), [key, marked], { key: 'issue' })
  const answer = data?.key === key ? data : undefined
  const loaded = answer?.issue
  knowFiles(loaded?.files)

  // Local edits made after this load show over it; a later load wins.
  const patch = loaded ? patches[loaded.value.id] : undefined
  const issue: IssueDetail | undefined = loaded && (patch && patch.at > loaded.at ? { ...loaded.value, ...patch.value } : loaded.value)

  const siblings = useMemo(() => listOrder(all, params, folded), [all, params, folded])
  const index = siblings.findIndex((i) => i.identifier === key || i.id === issue?.id)
  // Stepping through siblings replaces this page (no Back step per issue) and keeps the list it came from.
  const go = (other: Issue) => void navigate(`/issues/${other.identifier}`, { replace: true, state })
  const prev = index > 0 ? () => go(siblings[index - 1]) : undefined
  const next = index >= 0 && index < siblings.length - 1 ? () => go(siblings[index + 1]) : undefined
  // Opened from the list: back to it. Opened at its path (a view, a link): to the list.
  const back = () => void (state?.list != null ? navigate(-1) : navigate('/issues'))

  const focusOn = issue?.id ?? siblings[index]?.id
  useEffect(() => {
    if (focusOn) setFocusId(focusOn)
  }, [focusOn, setFocusId])

  useEffect(() => {
    setTitle(issue ? `${issue.identifier} ${issue.title}` : key)
  }, [issue?.identifier, issue?.title, key])

  // "This item can't be opened", over the page. A kept answer shows before this page asks again: thrown then, the page
  // would never ask, and Try again would find the same answer.
  const [asked, setAsked] = useState<string>()
  useEffect(() => setAsked(key), [key])
  if (answer && !loaded && !error && asked === key && !loading) throw new Response(null, { status: 404 })

  useEffect(() => setMenu(null), [key])

  // Keyboard, as in Linear: j/k (↑/↓) previous / next issue, Esc back, s/p/a/l/m/e change a property. Renshi runs the
  // keys and lists them in ⌘K and on the ? sheet; in Notifications the keys are the list's.
  useCommands([
    {
      title: 'This issue',
      commands: [
        ...(next ? [{ id: 'next', label: 'Next issue', icon: 'chevron-down', keys: ['j', 'down'], run: next }] : []),
        ...(prev ? [{ id: 'previous', label: 'Previous issue', icon: 'chevron-up', keys: ['k', 'up'], run: prev }] : []),
        { id: 'back', label: 'Back to the list', icon: 'arrow-left', keys: 'esc', run: back },
        ...(issue ? kindCommands(setMenu) : [])
      ]
    }
  ])

  const nav = (
    <>
      <ButtonGroup>
        <Button size="icon-sm" variant="outline" aria-label="Previous issue" disabled={!prev} onClick={prev}>
          <ChevronUpIcon />
        </Button>
        <Button size="icon-sm" variant="outline" aria-label="Next issue" disabled={!next} onClick={next}>
          <ChevronDownIcon />
        </Button>
      </ButtonGroup>
      {index >= 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {index + 1} / {siblings.length}
        </span>
      )}
    </>
  )

  if (error)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <AppToolbar className="gap-2">
          {nav}
          <span className="text-sm tabular-nums">{key}</span>
        </AppToolbar>
        <ViewLayout className="min-h-0 flex-1">
          <ViewLayoutMain>
            <ViewLayoutContent>
              <Alert variant="destructive">
                <AlertTitle>Could not load the issue</AlertTitle>
                <AlertDescription>{String(error)}</AlertDescription>
              </Alert>
            </ViewLayoutContent>
          </ViewLayoutMain>
        </ViewLayout>
      </div>
    )
  if (!issue)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <AppToolbar className="gap-2">
          {nav}
          <span className="text-sm tabular-nums">{key}</span>
        </AppToolbar>
        <ViewLayout className="min-h-0 flex-1">
          <ViewLayoutMain>
            <ViewLayoutContent>
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
                <Skeleton className="h-7 w-2/3" />
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            </ViewLayoutContent>
          </ViewLayoutMain>
          {!embedded && (
            <ViewLayoutSidebar side="right" className="w-72">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-7 w-full" />
              ))}
            </ViewLayoutSidebar>
          )}
        </ViewLayout>
      </div>
    )

  return <Page issue={issue} meta={meta.data} onSave={save} menu={menu} setMenu={setMenu} nav={nav} reload={reload} marked={marked} />
}

function Page({
  issue,
  meta,
  onSave,
  menu,
  setMenu,
  nav,
  reload,
  marked
}: {
  issue: IssueDetail
  meta: Meta | null
  onSave: (issue: Issue, input: IssueInput) => Promise<void>
  menu: Kind | null
  setMenu: (kind: Kind | null) => void
  nav: ReactNode
  reload: () => void
  /** The comment or change the page was opened on. */
  marked: string | null
}) {
  const embedded = useEmbedded()
  const [editingTitle, setEditingTitle] = useState(false)
  const [title, setTitleText] = useState(issue.title)
  const [editingDesc, setEditingDesc] = useState(false)
  const [desc, setDesc] = useState(issue.description ?? '')
  const [comment, setComment] = useState('')
  const [posting, setPosting] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  useEffect(() => {
    setEditingTitle(false)
    setEditingDesc(false)
    setComment('')
  }, [issue.id])

  const linked = useShared().sessions.get(issue.id) ?? []
  const item = issueItem(issue)
  const activity = [...issue.history, ...issue.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const opts = issueOptions(issue, meta)
  const save = (input: IssueInput) => onSave(issue, input)

  const picker = (kind: Kind, icon: ReactNode, text: string) => (
    <Picker
      options={opts[kind]}
      value={kindValue(issue, kind)}
      multi={kind === 'labels'}
      onChange={(v) => save(kindInput(kind, v))}
      open={menu === kind}
      onOpenChange={(o) => setMenu(o ? kind : null)}
      placeholder={KIND_PLACEHOLDER[kind]}
    >
      <Button size="sm" variant="ghost" className="min-w-0 justify-start">
        {icon}
        <span className="truncate">{text}</span>
      </Button>
    </Picker>
  )
  const status = picker('status', <StateIcon type={issue.state.type} />, issue.state.name)
  const priority = picker('priority', <PriorityIcon priority={issue.priority} />, PRIORITIES[issue.priority]?.label ?? 'No priority')
  const assignee = picker('assignee', <UserAvatar user={issue.assignee} />, issue.assignee?.name ?? 'No assignee')
  const estimate = opts.estimate.length > 0 && picker('estimate', <TriangleIcon />, issue.estimate == null ? 'No estimate' : issue.estimate + ' points')
  const project = picker('project', <BoxIcon />, issue.project?.name ?? 'No project')
  const dueDate = (
    <Popover open={dateOpen} onOpenChange={setDateOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="min-w-0 justify-start">
          <CalendarIcon />
          <span className="truncate">{issue.dueDate ? format(new Date(issue.dueDate), 'MMM d, yyyy') : 'No due date'}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={issue.dueDate ? new Date(issue.dueDate) : undefined}
          onSelect={(d: Date | undefined) => {
            setDateOpen(false)
            void save({ dueDate: d ? format(d, 'yyyy-MM-dd') : null })
          }}
        />
        {issue.dueDate && (
          <div className="flex justify-end border-t p-2">
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setDateOpen(false)
                void save({ dueDate: null })
              }}
            >
              Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
  const labels = (
    <div className="flex flex-wrap items-center gap-1">
      {issue.labels.map((l) => (
        <Badge key={l.id} variant="outline">
          {l.name}
        </Badge>
      ))}
      <Picker
        options={opts.labels}
        value={kindValue(issue, 'labels')}
        multi
        onChange={(v) => save(kindInput('labels', v))}
        open={menu === 'labels'}
        onOpenChange={(o) => setMenu(o ? 'labels' : null)}
        placeholder={KIND_PLACEHOLDER.labels}
      >
        <Button size="icon-xs" variant="ghost" aria-label="Change labels">
          <PlusIcon />
        </Button>
      </Picker>
    </div>
  )

  const saveTitle = () => {
    const t = title.trim()
    setEditingTitle(false)
    if (t && t !== issue.title) void save({ title: t })
  }
  const postComment = async () => {
    if (!comment.trim()) return
    setPosting(true)
    try {
      await addComment(issue.id, comment.trim())
      setComment('')
      reload()
    } catch (e: any) {
      toast.error(e.message ?? String(e))
    } finally {
      setPosting(false)
    }
  }
  const copyLink = async () => {
    await navigator.clipboard.writeText(issue.url)
    toast('Link copied')
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar className="gap-2">
        {nav}
        <span className="flex min-w-0 items-center gap-1 text-sm">
          <span className="truncate text-muted-foreground">{issue.team.name}</span>
          <span className="text-muted-foreground">›</span>
          {/* The issue itself, dragged onto a chat's message box. */}
          <span className="cursor-grab tabular-nums" {...draggable(item)}>
            {issue.identifier}
          </span>
        </span>
        <AppToolbarSpacer />
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => void startSession(item)}>
            <PlayIcon data-icon="inline-start" />
            Start
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Copy link" onClick={copyLink}>
                <LinkIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy link</TooltipContent>
          </Tooltip>
          <Button size="sm" variant="ghost" onClick={() => openUrl(issue.url)}>
            <ExternalLinkIcon data-icon="inline-start" />
            Open in Linear
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="More">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <AttachToChatMenuItem object={item} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </AppToolbar>
      <ViewLayout className="min-h-0 flex-1">
        <ViewLayoutMain>
          <ViewLayoutContent>
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
              {editingTitle ? (
                <Textarea
                  autoFocus
                  aria-label="Title"
                  rows={2}
                  className="min-h-0 resize-none font-semibold"
                  value={title}
                  onChange={(e) => setTitleText(e.target.value)}
                  onBlur={saveTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      saveTitle()
                    }
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setEditingTitle(false)
                    }
                  }}
                />
              ) : (
                <Button
                  variant="ghost"
                  className="h-auto justify-start px-2 py-1 text-left text-base font-semibold whitespace-normal"
                  onClick={() => {
                    setTitleText(issue.title)
                    setEditingTitle(true)
                  }}
                >
                  {issue.title}
                </Button>
              )}

              {/* In Notifications the pane is narrow: the sidebar's content, under the title. */}
              {embedded && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center gap-1">
                    {status}
                    {priority}
                    {assignee}
                    {estimate}
                    {dueDate}
                    {project}
                    {labels}
                  </div>
                  <div className="px-2">
                    <SessionsSection issue={issue} linked={linked} />
                  </div>
                </div>
              )}

              {editingDesc ? (
                <div className="flex flex-col gap-2">
                  <Textarea autoFocus className="min-h-64 font-mono text-xs" value={desc} onChange={(e) => setDesc(e.target.value)} />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditingDesc(false)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setEditingDesc(false)
                        if (desc !== (issue.description ?? '')) void save({ description: desc })
                      }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  {issue.description ? (
                    <div className="px-2 text-sm">
                      <MarkdownContent text={withFiles(issue.description)} />
                    </div>
                  ) : null}
                  <Button
                    size="xs"
                    variant="ghost"
                    className="self-start text-muted-foreground"
                    onClick={() => {
                      setDesc(issue.description ?? '')
                      setEditingDesc(true)
                    }}
                  >
                    {issue.description ? 'Edit description' : 'Add description…'}
                  </Button>
                </div>
              )}

              <Separator />

              <div className="flex flex-col gap-3">
                <span className="text-xs font-medium text-muted-foreground">Activity</span>
                <div className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
                  <UserAvatar user={issue.creator} />
                  <span>
                    {issue.creator?.name ?? 'Someone'} created the issue · {formatDistanceToNow(new Date(issue.createdAt), { addSuffix: true })}
                  </span>
                </div>
                {activity.length > 0 && (
                  <ItemGroup className="gap-2">
                    {activity.map((entry) =>
                      'body' in entry ? (
                        // Dragged onto a chat's message box, the comment becomes an attachment there.
                        <CommentCard key={entry.id} comment={entry} marked={entry.id === marked} {...draggable(commentItem(issue, entry))} />
                      ) : (
                        <ChangeLine key={entry.id} change={entry} marked={entry.id === marked} />
                      )
                    )}
                  </ItemGroup>
                )}
                <div className="flex flex-col gap-2">
                  <Textarea
                    placeholder="Leave a comment…"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void postComment()
                    }}
                  />
                  <Button size="sm" variant="outline" className="self-end" disabled={posting || !comment.trim()} onClick={postComment}>
                    {posting && <Spinner data-icon="inline-start" />}
                    Comment
                  </Button>
                </div>
              </div>
            </div>
          </ViewLayoutContent>
        </ViewLayoutMain>

        {!embedded && (
          <ViewLayoutSidebar side="right" className="w-72">
            <SessionsSection issue={issue} linked={linked} />
            <ViewLayoutSection title="Properties">
              <Property label="Status">{status}</Property>
              <Property label="Priority">{priority}</Property>
              <Property label="Assignee">{assignee}</Property>
              {estimate && <Property label="Estimate">{estimate}</Property>}
              <Property label="Due date">{dueDate}</Property>
            </ViewLayoutSection>
            <ViewLayoutSection title="Labels">{labels}</ViewLayoutSection>
            <ViewLayoutSection title="Project">{project}</ViewLayoutSection>
          </ViewLayoutSidebar>
        )}
      </ViewLayout>
    </div>
  )
}

const Property = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[5rem_1fr] items-center gap-2">
    <span className="text-xs text-muted-foreground">{label}</span>
    {children}
  </div>
)

/** "Jonas Weber moved this from Todo to In Progress and assigned this to Maya Okafor". */
function ChangeLine({ change, marked }: { change: Change; marked: boolean }) {
  const { fromState, toState, fromAssignee, toAssignee } = change
  const did = [
    toState && `moved this${fromState ? ` from ${fromState.name}` : ''} to ${toState.name}`,
    toAssignee ? `assigned this to ${toAssignee.name}` : fromAssignee && `unassigned ${fromAssignee.name}`
  ].filter(Boolean)
  return (
    <div className={cn('flex items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground', marked && 'text-foreground ring-2 ring-ring')}>
      <UserAvatar user={change.actor} />
      <span>
        {change.actor?.name ?? 'Linear'} {did.join(' and ')} · {formatDistanceToNow(new Date(change.createdAt), { addSuffix: true })}
      </span>
    </div>
  )
}
