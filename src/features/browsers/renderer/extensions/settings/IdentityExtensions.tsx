import { useEffect, useRef, useState } from 'react'
import { CircleAlertIcon } from 'lucide-react'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { homeDir } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { report } from '@/lib/report'
import { sessionChannel } from '@/commands/session-channel'
import { SettingRow } from '@/settings/SettingRow'
import { CHROME_WEB_STORE_URL, type BrowserIdentity, type ExtensionFrom, type ExtensionProgress, type ExtensionView, type PreparedExtension } from '../../../shared'
import { browserExtensionsClient, browsersClient } from '../../client'
import { openLinkOn } from '../../link-browsers'
import { ExtensionConsentDialog } from '../ExtensionConsentDialog'
import { RemoveExtensionDialog } from '../RemoveExtensionDialog'
import { AddExtensionMenu } from './AddExtensionMenu'
import { AgentAccessDialog } from './AgentAccessDialog'
import { AddingExtensionRow, AGENTS_COLUMN, ExtensionSettingsRow, MORE_COLUMN, ON_COLUMN } from './ExtensionSettingsRow'
import { addingRow, extensionRow, followProgress, recordView, switchIntent, withRecord } from './extension-rows'

type Adding = Extract<ExtensionProgress, { phase: 'adding' }>

/** How long a row just turned on for agents stays tinted (4h). */
const FLASH_MS = 1200

/**
 * The identity page's Extensions (4a–4k), between Bookmarks and History: the identity's extensions in the toolbar's
 * order, each with "Agents can use it" (asked first, 4f/4g) and "On", what is being added (4d), Add extension (4b, 4c)
 * and what went wrong under the list (4k). The list is main's (`browserExtensions.list`: icons, gaps, status), the
 * switches settings' (`extension.set`), so a flip shows at once.
 *
 * `leaveForSession`: Settings leave for the session they came from; its id (null: there is none). The Chrome Web
 * Store and an extension's options open in a browser on the identity there.
 */
export function IdentityExtensions({
  identity,
  projects,
  leaveForSession
}: {
  identity: BrowserIdentity
  projects: string[]
  leaveForSession?: () => string | null
}) {
  const records = useSettings().browserIdentities.find((i) => i.id === identity.id)?.extensions ?? identity.extensions ?? []
  const recordsKey = JSON.stringify(records)
  const [views, setViews] = useState<ExtensionView[] | null>(null)
  const [adding, setAdding] = useState<ReadonlyMap<string, Adding>>(new Map())
  const [errors, setErrors] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [prepared, setPrepared] = useState<PreparedExtension | null>(null)
  const [asking, setAsking] = useState<ExtensionView | null>(null)
  const [removing, setRemoving] = useState<ExtensionView | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(flashTimer.current), [])

  // Main's list, again whenever it says the identity's extensions changed, or a switch changed in settings.
  useEffect(() => {
    let cancelled = false
    const read = () =>
      void browserExtensionsClient.list(identity.id).then(
        (list) => !cancelled && setViews(list),
        (err) => !cancelled && setErrors([errorMessage(err)])
      )
    read()
    const off = browserExtensionsClient.on('changed', (e) => e.identity === identity.id && read())
    return () => {
      cancelled = true
      off()
    }
  }, [identity.id, recordsKey])

  useEffect(
    () =>
      browserExtensionsClient.on('progress', (progress) => {
        if (progress.identity !== identity.id) return
        setAdding((now) => followProgress(now, progress).adding)
        const { error } = followProgress(new Map(), progress)
        if (error) setErrors([error])
      }),
    [identity.id]
  )

  const fail = (err: unknown) => setErrors([errorMessage(err)])
  const started = () => {
    setErrors([])
    setNote('')
  }
  const set = (id: string, change: { off?: boolean; pinned?: boolean; agents?: boolean }) => {
    started()
    applySettings({ type: 'extension.set', identity: identity.id, id, change }).catch(fail)
  }
  const prepare = async (from: ExtensionFrom) => {
    started()
    const read = await browserExtensionsClient.prepare(identity.id, from)
    if (read) setPrepared(read)
  }
  const review = (id: string) => {
    started()
    browserExtensionsClient.review(identity.id, id).then(setPrepared, fail)
  }
  const flip = (view: ExtensionView, which: 'on' | 'agents', on: boolean) => {
    const intent = switchIntent(view, which, on)
    if (intent.kind === 'review') review(view.id)
    else if (intent.kind === 'ask') setAsking(view)
    else set(view.id, intent.change)
  }
  const inSession = (what: string): string | null => {
    started()
    const session = leaveForSession?.() ?? null
    if (!session) setErrors([`Open a session first: ${what} opens in a ${identity.name} browser there.`])
    return session
  }

  const shown = (views ?? records.map(recordView)).map((view) => withRecord(view, records.find((r) => r.id === view.id)))
  const listed = new Set(shown.map((v) => v.id))
  const pending = [...adding.values()].filter((a) => !listed.has(a.id)).map(addingRow)
  const home = homeDir()

  return (
    <>
      <SettingRow id="identity-extensions" stacked label="Extensions" description={`In every ${identity.name} browser. Hidden in a browser a chat controls, unless agents can use it.`}>
        {shown.length + pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No extensions</p>
        ) : (
          <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
            <div className="flex h-7.5 items-center gap-3 bg-muted/50 pr-2 pl-4 text-xs font-medium text-muted-foreground" aria-hidden>
              <span className="flex-1" />
              <span className={AGENTS_COLUMN}>Agents can use it</span>
              <span className={ON_COLUMN}>On</span>
              <span className={MORE_COLUMN} />
            </div>
            {shown.map((view) => {
              const row = extensionRow(view, home)
              return (
                <ExtensionSettingsRow
                  key={view.id}
                  row={row}
                  gaps={view.gaps}
                  identity={identity.name}
                  flash={flash === view.id}
                  actions={{
                    on: (on) => flip(view, 'on', on),
                    agents: (on) => flip(view, 'agents', on),
                    pinned: (on) => set(view.id, { pinned: on }),
                    options: () => {
                      const session = inSession(`${view.name}’s options`)
                      if (!session) return
                      report(
                        browsersClient.open(session, { kind: 'identity', identity: identity.id }).then(async (browser) => {
                          sessionChannel.post(session, { kind: 'show-browser', id: browser })
                          await browserExtensionsClient.openOptions(browser, view.id)
                        }),
                        `Could not open ${view.name}’s options`
                      )
                    },
                    checkUpdate: () => {
                      started()
                      browserExtensionsClient.checkUpdate(identity.id, view.id).then(setNote, fail)
                    },
                    review: () => review(view.id),
                    reload: () => {
                      started()
                      browserExtensionsClient.reload(identity.id, view.id).catch(fail)
                    },
                    remove: () => setRemoving(view)
                  }}
                />
              )
            })}
            {pending.map((row) => (
              <AddingExtensionRow key={row.token} name={row.name} line={row.line} onCancel={() => report(browserExtensionsClient.cancel(row.token), `Could not stop adding ${row.name}`)} />
            ))}
          </div>
        )}
        {errors.map((error) => (
          <p key={error} role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
            <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        ))}
        {note && (
          <p role="status" className="text-sm text-muted-foreground">
            {note}
          </p>
        )}
        <AddExtensionMenu
          onStore={() => {
            const session = inSession('the Chrome Web Store')
            if (session) openLinkOn(session, CHROME_WEB_STORE_URL, { kind: 'identity', identity: identity.id })
          }}
          onLink={(link) => prepare({ kind: 'store', link })}
          onFolder={() => void prepare({ kind: 'unpacked' }).catch(fail)}
        />
      </SettingRow>
      <ExtensionConsentDialog prepared={prepared} onClose={() => setPrepared(null)} />
      <AgentAccessDialog
        target={asking}
        identity={identity.name}
        projects={projects}
        onAnswer={(yes) => {
          const view = asking
          setAsking(null)
          if (!yes || !view) return
          set(view.id, { agents: true })
          setFlash(view.id)
          clearTimeout(flashTimer.current)
          flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS)
        }}
      />
      <RemoveExtensionDialog
        target={removing && { identity: { id: identity.id, name: identity.name }, extension: { id: removing.id, name: removing.name, icon: removing.icon } }}
        onClose={() => setRemoving(null)}
      />
    </>
  )
}
