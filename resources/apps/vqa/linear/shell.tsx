import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useMatch } from 'react-router'
import { toast } from '@renshi/ui'
import { setCount, useEmbedded, useQuery, useStored } from '@renshi/app'
import { loadIssues, loadMeta, previewEdit, updateIssue, type Issue, type IssueDetail, type IssueInput, type Loaded, type Meta } from './data'
import { readList, type IssueLinkState, type ListParams } from './listing'
import { useIssueSessions } from './sessions'
import { TEAMS } from './settings'

export type Patch = { at: number; value: Partial<IssueDetail> }

/** What the list and the issue page share while the app runs: they are two routes under this one. */
interface Shared {
  meta: { data: Meta | null; error?: string }
  /** The list of the page on screen: the list route's own, or the one an issue was opened from (else the default list). */
  list: { data?: Loaded<Issue[]>; error?: string; loading: boolean }
  /** That list's parameters. */
  params: ListParams
  /** Its issues with the local edits made since they loaded. */
  all: Issue[]
  patches: Record<string, Patch>
  save: (issue: Issue, input: IssueInput) => Promise<void>
  /** The Renshi sessions linked to each issue, by its id. */
  sessions: ReturnType<typeof useIssueSessions>
  /** Folded groups (`grouping:key`), kept in the installation's database. */
  folded: string[]
  setFolded: (folded: string[]) => void
  /** The list's highlighted row: the issue page sets it, so Back lands on the issue last shown. */
  focusId: string | null
  setFocusId: (id: string | null) => void
}

const SharedContext = createContext<Shared | null>(null)

export function useShared(): Shared {
  const shared = useContext(SharedContext)
  if (!shared) throw new Error('useShared outside LinearShell')
  return shared
}

/** The `/issues` route: loads Linear's data once for the list and the issue pages under it. */
export function LinearShell() {
  const location = useLocation()
  const onIssue = useMatch('/issues/:key') !== null
  const search = onIssue ? ((location.state as IssueLinkState)?.list ?? '') : location.search
  const params = useMemo(() => readList(search), [search])
  const [patches, setPatches] = useState<Record<string, Patch>>({})
  const [folded, setFolded] = useStored<string[]>('folded', [])
  const [focusId, setFocusId] = useState<string | null>(null)
  // The settings page's teams (none = all), so the list waits for them before loading.
  const [teams, , teamsLoaded] = useStored<string[]>(TEAMS, [])
  const teamsKey = teams.join()

  const sessions = useIssueSessions()
  // Teams, labels, members and projects change little: kept 5 minutes for every page of the installation.
  const meta = useQuery(() => loadMeta(), [], { key: 'meta', fresh: 5 * 60_000 })
  // In Notifications an issue shows alone: no previous / next to load the list for.
  const embedded = useEmbedded()
  const ready = teamsLoaded && !embedded
  // The installation's other pages show the last list at once while it is asked again.
  const list = useQuery(
    () => (ready ? loadIssues(params.tab, params.closed, teams) : new Promise<never>(() => {})),
    [params.tab, params.closed, teamsKey, teamsLoaded],
    { key: ready ? 'issues' : undefined }
  )

  // The loaded issues with the local edits made since.
  const all = useMemo(() => {
    const at = list.data?.at ?? 0
    return (list.data?.value ?? []).map((i) => (patches[i.id] && patches[i.id].at > at ? ({ ...i, ...patches[i.id].value } as Issue) : i))
  }, [list.data, patches])

  useEffect(() => {
    if (params.tab === 'assigned' && !params.closed && list.data) setCount(list.data.value.length)
  }, [params.tab, params.closed, list.data])

  const save = async (issue: Issue, input: IssueInput) => {
    const at = Date.now()
    setPatches((p) => ({ ...p, [issue.id]: { at, value: { ...(p[issue.id]?.value ?? {}), ...previewEdit(issue, input, meta.data ?? null) } } }))
    try {
      const server = await updateIssue(issue.id, input)
      setPatches((p) => ({ ...p, [issue.id]: { at, value: { ...(p[issue.id]?.value ?? {}), ...server } } }))
    } catch (e: any) {
      setPatches((p) => {
        const { [issue.id]: _, ...rest } = p
        return rest
      })
      toast.error(e.message ?? String(e))
    }
  }

  const shared: Shared = {
    meta: { data: meta.data ?? null, error: meta.error },
    list: { data: list.data, error: list.error, loading: list.loading },
    params,
    all,
    patches,
    save,
    sessions,
    folded,
    setFolded,
    focusId,
    setFocusId
  }
  return (
    <SharedContext.Provider value={shared}>
      <Outlet />
    </SharedContext.Provider>
  )
}
