import { useEffect, useState, type ReactNode } from 'react'
import { LockIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { DialogFooter } from '@renshi/design/components/dialog'
import { Skeleton } from '@renshi/design/components/skeleton'
import { Spinner } from '@renshi/design/components/spinner'
import { chromiumBrowserName, type BrowserIdentity, type ChromeImportRequest, type ChromeProfile, type ChromeProfileContents, type ChromiumBrowser, type ImportInto } from '../../shared'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { projectName } from '@/lib/sessions'
import { cn } from '@/lib/utils'
import { chromeImportClient } from '../client'
import { ExtensionCallout } from '../extensions/ExtensionCallout'
import { identityProjects, nameList } from '../identities'
import { IntoFields, type IntoChoice } from './IntoFields'
import { SignInsList } from './SignInsList'
import { anythingPicked, cleanName, defaultKinds, defaultTicks, nameTaken, pickedSites } from './sites'
import { browserOf, counted, extensionsWords, formatCount, formatDay, newExtensionsWords } from './words'

type Kinds = { bookmarks: boolean; history: boolean; extensions: boolean }
type Read = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; contents: ChromeProfileContents }

/**
 * What comes over (3, 3a–3i, 6b), in one dialog: Into (a new identity named after the profile, or one that exists;
 * none when the identity is fixed, 3d), the note on who will see these sign-ins or the warning (3c), the sign-ins site
 * by site, then bookmarks, history and extensions as a whole. `fixed`: opened from an identity's page; `again`: Bring
 * over again into it (6b), framed by the last import.
 */
export function ImportStep({
  browser,
  dir,
  profile,
  fixed,
  again,
  project,
  header,
  onCancel,
  onStarted
}: {
  browser: ChromiumBrowser
  dir: string
  /** The profile as the profiles step listed it, while its contents are read. */
  profile?: Pick<ChromeProfile, 'name'>
  fixed?: BrowserIdentity
  again?: boolean
  /** From a session's New identity…: the new identity is given to that project (1d). */
  project?: string
  /** The dialog's header, given the title and the profile's line. */
  header: (title: string, contents: ChromeProfileContents | null) => ReactNode
  onCancel: () => void
  onStarted: (identity: string) => void
}) {
  const settings = useSettings()
  const projects = useProjects()
  const names = new Map(projects.map((p) => [p.path, p.name]))
  const identities = settings.browserIdentities.map((i) => ({ id: i.id, name: i.name, projects: identityProjects(settings, i.id, names) }))
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [kinds, setKinds] = useState<Kinds>({ bookmarks: false, history: false, extensions: false })
  const [query, setQuery] = useState('')
  const [more, setMore] = useState(false)
  const [into, setInto] = useState<IntoChoice>({ mode: 'new', name: profile?.name ?? '', edited: false, existing: identities[0]?.id ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let gone = false
    chromeImportClient.contents(browser, dir, fixed?.id).then(
      (contents) => {
        if (gone) return
        setRead({ status: 'ready', contents })
        setTicked(defaultTicks(contents))
        setKinds(defaultKinds(contents))
        setInto((now) => (now.edited ? now : { ...now, name: contents.profile.name }))
      },
      (err: unknown) => !gone && setRead({ status: 'error', message: errorMessage(err) })
    )
    return () => {
      gone = true
    }
  }, [browser, dir, fixed?.id, attempt])

  const contents = read.status === 'ready' ? read.contents : null
  const browserName = chromiumBrowserName(browser)
  const windows = contents?.signInsUnavailable === 'windows'
  const sites = contents && !windows ? pickedSites(contents, ticked) : []
  const target = fixed ? { name: fixed.name, projects: identityProjects(settings, fixed.id, names) } : into.mode === 'existing' ? identities.find((i) => i.id === into.existing) : undefined
  const newName = cleanName(into.name)
  const nameError = !fixed && into.mode === 'new' ? nameTaken(into.name, settings.browserIdentities) : null
  const intoReady = fixed ? true : into.mode === 'new' ? !!newName && !nameError : !!target
  const can = !!contents && !busy && intoReady && anythingPicked(sites, kinds)

  const start = async () => {
    if (!contents || !can) return
    const to: ImportInto = fixed
      ? { kind: 'identity', id: fixed.id }
      : into.mode === 'new'
        ? { kind: 'new', name: newName, ...(project ? { project } : {}) }
        : { kind: 'identity', id: into.existing }
    const request: ChromeImportRequest = { browser, profile: dir, into: to, sites, ...kinds }
    setBusy(true)
    setError('')
    try {
      const { identity } = await chromeImportClient.start(request)
      onStarted(identity)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const title = again && fixed ? `Bring over again from ${browserName} into ${fixed.name}` : fixed ? `Import from ${browserName} into ${fixed.name}` : `Import from ${browserName}`
  const who = fixed?.name ?? (into.mode === 'new' ? newName || 'the new identity' : (target?.name ?? 'the identity'))
  const signedIn = sites.length ? `: it will be signed in to the ${counted(sites.length, 'site')} you pick here` : ''
  const given = (projectsOf: string[], name: string) => (
    <ExtensionCallout title={`${name} is given to ${nameList(projectsOf)}`}>
      <p>
        The agent there opens {name} browsers without asking{signedIn}.
      </p>
    </ExtensionCallout>
  )
  const note = (text: string) => <p className="text-xs text-muted-foreground">{text}</p>
  const whoSees = target
    ? target.projects.length
      ? given(target.projects, target.name)
      : note(`${target.name} is given to no project: nothing sees these sign-ins until you give it.`)
    : project
      ? (
          <ExtensionCallout title={`${newName || 'The new identity'} will be given to ${names.get(project) ?? projectName(project)}`}>
            <p>The agent there opens it without asking{signedIn}.</p>
          </ExtensionCallout>
        )
      : note('Not given to any project yet: nothing sees these sign-ins until you give it on its page or from a project’s New browser menu.')

  const againWords = contents?.again
  const alreadyHere = contents?.sites.filter((s) => s.already).length ?? 0

  return (
    <>
      {header(title, contents)}
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-1">
        {/* Into and who will see the sign-ins read as one block, closer together than the list under them. */}
        <div className="flex flex-col gap-2.5">
          {!fixed && <IntoFields into={into} onChange={setInto} identities={identities} profileName={contents?.profile.name ?? profile?.name ?? ''} nameError={nameError} />}
          {againWords &&
            note(
              `Since ${formatDay(againWords.since)}. New sites are ticked; the ${formatCount(alreadyHere)} already here are not: tick one to replace its sign-in here with ${browserName}’s. Nothing here is removed.`
            )}
          {whoSees}
        </div>
        {read.status === 'loading' && <Reading name={profile?.name} />}
        {read.status === 'error' && (
          <Alert variant="destructive">
            <AlertTitle>The profile couldn’t be read</AlertTitle>
            <AlertDescription>{read.message}</AlertDescription>
          </Alert>
        )}
        {contents && (
          <>
            {!windows && (
              <SignInsList contents={contents} ticked={ticked} onTicked={setTicked} query={query} onQuery={setQuery} more={more} onMore={setMore} />
            )}
            <div className="flex flex-col divide-y">
              {windows && (
                <KindRow
                  label="Sign-ins"
                  lead={<LockIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  description={`Can’t be brought over on Windows: ${browserName} keeps them to itself. Sign in to the sites in ${browserOf(who)} in Renshi; the agent asks you when it needs one.`}
                />
              )}
              {againWords ? (
                <>
                  <KindRow
                    label="Bookmarks"
                    on={kinds.bookmarks}
                    disabled={!againWords.bookmarks}
                    onChange={(bookmarks) => setKinds({ ...kinds, bookmarks })}
                    description={
                      againWords.bookmarks
                        ? `${formatCount(againWords.bookmarks)} new since ${formatDay(againWords.since)}, added ${fixed?.bookmarks?.length ? `to the ${formatCount(fixed.bookmarks.length)} ` : ''}here. None is removed.`
                        : 'Nothing new.'
                    }
                  />
                  <KindRow
                    label="History"
                    on={kinds.history}
                    disabled={!againWords.pages}
                    onChange={(history) => setKinds({ ...kinds, history })}
                    description={againWords.pages ? `${counted(againWords.pages, 'new page')}. Never shown to the agent.` : 'Nothing new.'}
                  />
                  <KindRow
                    label="Extensions"
                    on={kinds.extensions}
                    disabled={!againWords.extensions.some((e) => e.fromStore)}
                    onChange={(extensions) => setKinds({ ...kinds, extensions })}
                    description={newExtensionsWords(againWords.extensions)}
                  />
                </>
              ) : (
                <>
                  <KindRow
                    label="Bookmarks"
                    on={kinds.bookmarks}
                    disabled={!contents.bookmarks}
                    onChange={(bookmarks) => setKinds({ ...kinds, bookmarks })}
                    description={contents.bookmarks ? `${formatCount(contents.bookmarks)}, in their folders.` : 'None.'}
                  />
                  <KindRow
                    label="History"
                    on={kinds.history}
                    disabled={!contents.pages}
                    onChange={(history) => setKinds({ ...kinds, history })}
                    description={contents.pages ? `${counted(contents.pages, 'page')}. Never shown to the agent.` : 'None.'}
                  />
                  <KindRow
                    label="Extensions"
                    on={kinds.extensions}
                    disabled={!contents.extensions.some((e) => e.fromStore)}
                    onChange={(extensions) => setKinds({ ...kinds, extensions })}
                    description={extensionsWords(contents.extensions, browser)}
                  />
                </>
              )}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <p className="mr-auto self-center text-xs text-muted-foreground">{browserName} can stay open.</p>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        {read.status === 'error' ? (
          <Button
            onClick={() => {
              setRead({ status: 'loading' })
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </Button>
        ) : (
          <Button disabled={!can} onClick={() => void start()}>
            {busy && <Spinner data-icon="inline-start" />}
            {again ? 'Bring over' : 'Import'}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

/** 3a: the profile being read, the list's place held. */
function Reading({ name }: { name?: string }) {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <p className="flex items-center gap-2 text-2sm text-muted-foreground">
        <Spinner />
        {name ? `Reading ${name}’s sites, bookmarks and history…` : 'Reading the profile’s sites, bookmarks and history…'}
      </p>
      <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className="flex h-8 items-center gap-2.5 px-3">
            <Skeleton className="size-4" />
            <Skeleton className="size-4" />
            {n % 2 ? <Skeleton className="h-3 w-24" /> : <Skeleton className="h-3 w-36" />}
          </div>
        ))}
      </div>
    </div>
  )
}

/** One of the kinds that come over as a whole: a tick, its name, what it holds. */
function KindRow({
  label,
  description,
  on,
  disabled,
  onChange,
  lead
}: {
  label: string
  description: string
  on?: boolean
  disabled?: boolean
  onChange?: (on: boolean) => void
  /** In place of the tick (Windows' Sign-ins: a lock). */
  lead?: ReactNode
}) {
  return (
    <label className="flex items-start gap-2.5 py-2.5">
      {lead ?? <Checkbox className="mt-0.5" checked={!!on && !disabled} disabled={disabled} onCheckedChange={(v) => onChange?.(v === true)} />}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('text-sm font-medium', (disabled || lead) && 'text-muted-foreground')}>{label}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </span>
    </label>
  )
}
