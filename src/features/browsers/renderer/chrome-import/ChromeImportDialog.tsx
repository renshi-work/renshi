import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { chromiumBrowserName, type BrowserIdentity, type ChromeProfile, type ChromiumBrowser } from '../../shared'
import { ignore } from '@/lib/report'
import { ImportStep } from './ImportStep'
import { BrowserMark, ProfileAvatar } from './marks'
import { ProfilesStep, profilesIntro } from './ProfilesStep'
import { refreshChromeBrowsers, useChromeBrowsers } from './store'
import { TextLink } from './TextLink'
import { installedBrowsers, onlyProfile } from './words'

type Step = { kind: 'profiles' } | { kind: 'import'; browser: ChromiumBrowser; dir: string; profile?: ChromeProfile }

export interface ChromeImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Opened from an identity's page (1b, 3d): the import goes into it, no Into row. */
  identity?: BrowserIdentity
  /** Bring over again (6a, 6b): straight to what comes over, fixed to that profile and `identity`. */
  again?: { browser: ChromiumBrowser; dir: string }
  /** From a session's New identity… (1d): the new identity is given to that project. */
  project?: string
  /** Started: the dialog closes and the caller opens the identity's page (4). */
  onStarted: (identity: string) => void
}

/**
 * Import from Chrome's one dialog: the profiles step (2), skipped when there is nothing to pick, then what comes over
 * (3). Every opening starts afresh and reads the browsers again (the list shows at once when known).
 */
export function ChromeImportDialog(props: ChromeImportDialogProps) {
  const { open, onOpenChange } = props
  // A new flow per opening; the last one stays drawn while the dialog fades out.
  const [opened, setOpened] = useState(0)
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setOpened((n) => n + 1)
  }
  useEffect(() => {
    if (open) refreshChromeBrowsers().catch(ignore)
  }, [open])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100vh-4rem)] flex-col gap-4 sm:max-w-160">
        {opened > 0 && <Flow key={opened} {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function Flow({ identity, again, project, onOpenChange, onStarted }: ChromeImportDialogProps) {
  const found = useChromeBrowsers()
  const [step, setStep] = useState<Step>(() => {
    if (again) return { kind: 'import', ...again }
    const only = onlyProfile(found)
    return only ? { kind: 'import', browser: only.browser, dir: only.dir, profile: only } : { kind: 'profiles' }
  })
  // The browsers read after opening: with one profile only, nothing to pick (2).
  const [picked, setPicked] = useState(false)
  const only = onlyProfile(found)
  if (step.kind === 'profiles' && !picked && only) setStep({ kind: 'import', browser: only.browser, dir: only.dir, profile: only })

  const close = () => onOpenChange(false)
  const several = (installedBrowsers(found) ?? []).length > 1

  if (step.kind === 'profiles') {
    const name = several ? 'a browser' : chromiumBrowserName(installedBrowsers(found)?.[0]?.browser ?? 'chrome')
    const error = !!found && 'error' in found
    return (
      <>
        <Header browser={several ? undefined : (installedBrowsers(found)?.[0]?.browser ?? 'chrome')} title={identity ? `Import from ${name} into ${identity.name}` : `Import from ${name}`}>
          {!error && profilesIntro(found)}
        </Header>
        <div className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-1">
          <ProfilesStep
            found={found}
            onPick={(profile) => {
              setPicked(true)
              setStep({ kind: 'import', browser: profile.browser, dir: profile.dir, profile })
            }}
          />
        </div>
        <DialogFooter>
          {!error && <p className="mr-auto self-center text-xs text-muted-foreground">{several ? 'The browsers' : name} can stay open.</p>}
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          {error && <Button onClick={() => refreshChromeBrowsers().catch(ignore)}>Try again</Button>}
        </DialogFooter>
      </>
    )
  }

  const profiles = (installedBrowsers(found) ?? []).reduce((n, b) => n + b.profiles.length, 0)
  const change =
    !again && profiles > 1
      ? () => {
          setPicked(true)
          setStep({ kind: 'profiles' })
        }
      : undefined
  return (
    <ImportStep
      key={`${step.browser}:${step.dir}`}
      browser={step.browser}
      dir={step.dir}
      profile={step.profile ?? (again && identity?.fromChrome ? identity.fromChrome.profile : undefined)}
      fixed={identity}
      again={!!again}
      project={project}
      onCancel={close}
      onStarted={onStarted}
      header={(title, contents) => (
        <Header browser={step.browser} title={title}>
          <ProfileLine profile={contents?.profile ?? step.profile ?? (again ? identity?.fromChrome?.profile : undefined)} onChange={change} />
        </Header>
      )}
    />
  )
}

/** The dialog's head: the browser's mark on a tile, the title, a muted line under it. */
function Header({ browser, title, children }: { browser?: ChromiumBrowser; title: string; children?: ReactNode }) {
  return (
    <DialogHeader className="flex-row items-start gap-3.5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-background shadow-xs">
        <BrowserMark browser={browser ?? 'chromium'} className="size-6" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1">
        <DialogTitle>{title}</DialogTitle>
        {children ? <DialogDescription>{children}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
      </div>
    </DialogHeader>
  )
}

/** "Ⓐ Anouar · anouar@renshi.work  Change". */
function ProfileLine({ profile, onChange }: { profile?: Pick<ChromeProfile, 'name' | 'email' | 'initial' | 'color' | 'picture'> | { name: string; email?: string }; onChange?: () => void }) {
  if (!profile) return null
  const { name } = profile
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-2sm">
      <ProfileAvatar profile={profile} className="size-3.5" />
      <span className="truncate font-medium text-foreground">{name}</span>
      <span aria-hidden>·</span>
      <span className="truncate">{profile.email ?? 'Not signed in to Google'}</span>
      {onChange && (
        <TextLink className="ml-1.5" onClick={onChange}>
          Change
        </TextLink>
      )}
    </span>
  )
}
