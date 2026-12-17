import type { ReactNode } from 'react'
import { FolderGit2Icon, PlusIcon } from 'lucide-react'
import { isSecretKey, type AppListing, type AppInstallation } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { CodeBlockCopyButton } from '@renshi/design/components/code-block'
import { Avatar, AvatarFallback } from '@renshi/design/components/avatar'
import { AppPublisher } from './AppFacts'
import { appLicense, appSource } from './app-facts'
import { MarkdownContent } from '@/components/MarkdownContent'
import { versionDay } from '../sharing/app-updates'
import { keyWithArticle } from '../apps'
import { cn } from '@/lib/utils'

/** The README without the title it starts with: the page has it. */
const withoutTitle = (markdown: string) => markdown.replace(/^\s*#\s[^\n]*\n+/, '')

/** What an app does, and the facts about it: the same on every installation of it, and before the first one. */
export function AppAboutTab({
  app,
  installation,
  installations,
  onHistory,
  onInstallation,
  onAddAnother
}: {
  app: AppListing
  installation?: AppInstallation
  installations: AppInstallation[]
  onHistory: () => void
  onInstallation: (installation: AppInstallation) => void
  onAddAnother: () => void
}) {
  // Not on this computer yet: the version Install would bring.
  const version = app.version ?? app.history[0]?.version
  const at = app.version ? app.versionAt : app.history[0]?.at
  const keys = (app.manifest.keys ?? []).filter(isSecretKey)
  const source = appSource(app)
  return (
    <div className="flex gap-8">
      <div className="min-w-0 flex-1">
        {app.about ? (
          <MarkdownContent text={withoutTitle(app.about)} images />
        ) : (
          app.manifest.description && <p className="text-sm">{app.manifest.description}</p>
        )}
      </div>
      <dl className="flex w-48 shrink-0 flex-col gap-4 text-sm">
        {app.included ? (
          // Shipped with Renshi: Renshi makes it, and it comes with each version of Renshi.
          <>
            <Fact label="Made by">
              <span className="flex min-w-0 items-center gap-1.5">
                <Avatar className="size-4" aria-hidden>
                  <AvatarFallback className="text-xs">R</AvatarFallback>
                </Avatar>
                Renshi
              </span>
            </Fact>
            <Fact label="Version">
              <span>Comes with Renshi</span>
            </Fact>
          </>
        ) : (
          <>
            <Fact label="Source">
              {source.kind === 'repository' ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  <FolderGit2Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{source.text}</span>
                  {source.repository && <CodeBlockCopyButton value={source.repository.url} title="Copy link" />}
                </span>
              ) : (
                <span>{source.text}</span>
              )}
            </Fact>
            <Fact label="Publisher">
              <AppPublisher app={app} />
            </Fact>
            <Fact label="License">
              <span className="truncate">{appLicense(app)}</span>
            </Fact>
            {version && (
              <Fact label="Version">
                <span className="tabular-nums">{[version, at && versionDay(at)].filter(Boolean).join(' · ')}</span>
                {installation && app.update && (
                  <Button variant="link" size="xs" className="h-auto self-start p-0" onClick={onHistory}>
                    <span aria-hidden className="size-1.5 rounded-full bg-info" />
                    {app.update.version} available
                  </Button>
                )}
              </Fact>
            )}
          </>
        )}
        {keys.length > 0 && (
          <Fact label="Needs">
            {keys.map((key) => {
              const needed = keyWithArticle(key)
              return <span key={key.name}>{needed.charAt(0).toUpperCase() + needed.slice(1)}</span>
            })}
          </Fact>
        )}
        {installations.length > 1 && (
          <Fact label="Installed as">
            {installations.map((i) => (
              <Button
                key={i.id}
                variant="link"
                size="sm"
                className={cn('h-auto max-w-full self-start p-0', i.id !== installation?.id && 'font-normal')}
                aria-current={i.id === installation?.id || undefined}
                onClick={() => i.id !== installation?.id && onInstallation(i)}
              >
                <span className="truncate">{i.name}</span>
              </Button>
            ))}
            {!app.manifest.single && (
              <Button variant="ghost" size="xs" className="-ml-2 self-start" onClick={onAddAnother}>
                <PlusIcon data-icon="inline-start" />
                Add another
              </Button>
            )}
          </Fact>
        )}
      </dl>
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-col gap-1">{children}</dd>
    </div>
  )
}
