import { useState } from 'react'
import { BotIcon, ChevronRightIcon, EllipsisIcon, PencilIcon, PlusIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { NO_PROFILE, allProfiles, isNoProfile, resolveProfile } from '../../../shared/profiles'
import type { AgentProfile } from '../../../shared/core/profiles'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { DeleteProfileDialog } from '@/settings/DeleteProfileDialog'
import { PROFILE_TOOLS, ProfileEditor } from '@/settings/ProfileEditor'
import type { SettingsPageProps } from '@/settings/page-entry'
import { SettingRows, SettingsPage } from '@/settings/SettingsPage'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'

/**
 * Agent profiles: what a chat's agent is for (its instructions) and which of the app's tools it
 * gets. Every one is the user's to edit or delete (a new install starts with QA and General), and
 * a chat can also run with no agent at all. The editor takes the page over for one profile. The
 * list is the search anchor (`profiles`); a target `profile:<id>` opens that one.
 */
export function ProfilesSettings({ target }: Pick<SettingsPageProps, 'target'>) {
  const settings = useSettings()
  const profiles = allProfiles(settings)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [seenTarget, setSeenTarget] = useState<number>()
  if (target && target.nonce !== seenTarget) {
    setSeenTarget(target.nonce)
    if (target.id.startsWith('profile:')) setEditing(target.id.slice('profile:'.length))
  }
  const [deleting, setDeleting] = useState<AgentProfile | null>(null)

  const close = () => setEditing(null)
  const save = (profile: AgentProfile) => {
    saveSettings({ type: 'profile.save', profile })
    close()
  }
  const remove = (profile: AgentProfile) => {
    // Deleting the default profile makes "No profile" the default (main/settings/profiles.ts); another can be made default from its ⋯ menu.
    saveSettings({ type: 'profile.delete', id: profile.id })
    setDeleting(null)
    if (editing === profile.id) close()
  }

  const current = editing && editing !== 'new' ? profiles.find((p) => p.id === editing) : undefined
  if (editing === 'new' || current) {
    return (
      <>
        <ProfileEditor
          key={editing}
          profile={current}
          taken={[NO_PROFILE.name, ...profiles.filter((p) => p.id !== current?.id).map((p) => p.name)]}
          onSave={save}
          onCancel={close}
          onDelete={current ? () => setDeleting(current) : undefined}
        />
        <DeleteProfileDialog profile={deleting} onDelete={remove} onClose={() => setDeleting(null)} />
      </>
    )
  }

  const defaultId = resolveProfile(settings, settings.defaultProfile).id
  // The default agent comes first; "No agent" has a row too, so it can be made the default.
  const rows = [...profiles, NO_PROFILE].sort((a, b) => Number(b.id === defaultId) - Number(a.id === defaultId))
  return (
    <>
      <SettingsPage
        title="Profiles"
        description="The instructions and app tools a chat's agent starts with. New sessions and chats take the profile last used in their project, else the default one. Changes apply to new chats."
        actions={
          <Button size="sm" onClick={() => setEditing('new')}>
            <PlusIcon data-icon="inline-start" />
            New profile
          </Button>
        }
      >
        <div id="setting-profiles" className="-mx-3 flex scroll-mt-6 flex-col gap-3 rounded-lg px-3 py-2 transition-colors duration-700">
          <SettingRows>
            {rows.map((profile) => (
              <ProfileRow
                key={profile.id}
                profile={profile}
                isDefault={profile.id === defaultId}
                onMakeDefault={() => saveSettings({ type: 'profile.default', id: profile.id })}
                onEdit={isNoProfile(profile) ? undefined : () => setEditing(profile.id)}
                onDelete={isNoProfile(profile) ? undefined : () => setDeleting(profile)}
              />
            ))}
          </SettingRows>
          {profiles.length === 0 && (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BotIcon />
                </EmptyMedia>
                <EmptyTitle>No profiles yet</EmptyTitle>
                <EmptyDescription>
                  Create a profile to give chats instructions and the app's tools: the browser, test results and artifacts.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setEditing('new')}>
                  <PlusIcon data-icon="inline-start" />
                  New profile
                </Button>
              </EmptyContent>
            </Empty>
          )}
        </div>
      </SettingsPage>
      <DeleteProfileDialog profile={deleting} onDelete={remove} onClose={() => setDeleting(null)} />
    </>
  )
}

/** One agent: a click edits it, ⋯ makes it the default, edits or deletes it. "No agent" is only made default. */
function ProfileRow({
  profile,
  isDefault,
  onMakeDefault,
  onEdit,
  onDelete
}: {
  profile: AgentProfile
  isDefault: boolean
  onMakeDefault: () => void
  onEdit?: () => void
  onDelete?: () => void
}) {
  const tools = PROFILE_TOOLS.filter((t) => profile.tools[t.key])
  const body = (
    <>
      <span className="flex items-center gap-2">
        <span className="truncate text-sm font-medium">{profile.name || 'Untitled profile'}</span>
        {isDefault && <Badge variant="secondary">Default</Badge>}
      </span>
      {profile.description && <span className="line-clamp-2 text-sm text-muted-foreground">{profile.description}</span>}
      {!isNoProfile(profile) && (
        <span className="flex flex-wrap items-center gap-1.5">
          {tools.length ? (
            tools.map((t) => (
              <Badge key={t.key} variant="outline">
                {t.label}
              </Badge>
            ))
          ) : (
            <Badge variant="outline">No app tools</Badge>
          )}
        </span>
      )}
    </>
  )
  const hasMenu = !isDefault || onEdit || onDelete
  return (
    <div className={cn('-mx-3 flex items-center gap-1 rounded-lg', onEdit && 'hover:bg-muted/50 has-focus-visible:bg-muted/50')}>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="flex min-w-0 flex-1 cursor-default items-center gap-4 rounded-lg px-3 py-3.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">{body}</span>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col gap-1 px-3 py-3.5">{body}</div>
      )}
      {hasMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="mr-2 shrink-0" aria-label={`${profile.name || 'Profile'} actions`}>
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              {!isDefault && (
                <DropdownMenuItem onSelect={onMakeDefault}>
                  <StarIcon />
                  Make default
                </DropdownMenuItem>
              )}
              {onEdit && (
                <DropdownMenuItem onSelect={onEdit}>
                  <PencilIcon />
                  Edit
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            {onDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                    <Trash2Icon />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
