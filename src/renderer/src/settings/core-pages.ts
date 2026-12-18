import {
  BotIcon,
  GitBranchIcon,
  KeyboardIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  VariableIcon,
  WrenchIcon
} from 'lucide-react'
import { AdvancedSettings } from '@/settings/AdvancedSettings'
import { AppearanceSettings } from '@/settings/AppearanceSettings'
import { EnvironmentSettings } from '@/settings/EnvironmentSettings'
import { GeneralSettings } from '@/settings/GeneralSettings'
import { GitSettings } from '@/settings/GitSettings'
import { ProfilesSettings } from '@/settings/ProfilesSettings'
import { ShortcutsSettings } from '@/settings/ShortcutsSettings'
import { projectPage, type StaticSettingsPageId } from '@/settings/page-ids'
import { isMac } from '@/lib/platform'
import type { SettingEntry, SettingsPageEntry } from './page-entry'

/** The Settings pages that are still core code (a feature's comes from its renderer side, see ./pages.ts). */
type Page<Id extends StaticSettingsPageId> = SettingsPageEntry<Id>

export const generalPage: Page<'general'> = { id: 'general', label: 'General', icon: SlidersHorizontalIcon, group: 'Personal', Page: GeneralSettings }
export const appearancePage: Page<'appearance'> = { id: 'appearance', label: 'Appearance', icon: PaletteIcon, group: 'Personal', Page: AppearanceSettings }
export const shortcutsPage: Page<'shortcuts'> = { id: 'shortcuts', label: 'Keyboard shortcuts', icon: KeyboardIcon, group: 'Personal', Page: ShortcutsSettings }
export const gitPage: Page<'git'> = { id: 'git', label: 'Git', icon: GitBranchIcon, group: 'Personal', Page: GitSettings }
export const environmentPage: Page<'environment'> = { id: 'environment', label: 'Variables', icon: VariableIcon, group: 'Agents & environment', Page: EnvironmentSettings }
export const profilesPage: Page<'profiles'> = { id: 'profiles', label: 'Profiles', icon: BotIcon, group: 'Agents & environment', Page: ProfilesSettings }
export const advancedPage: Page<'advanced'> = { id: 'advanced', label: 'Advanced', icon: WrenchIcon, group: 'More', Page: AdvancedSettings }

/** The searchable rows of core settings, every page's (search lists them in this order). */
export const CORE_SETTING_ROWS: SettingEntry[] = [
  { id: 'send-with', page: 'general', label: 'Send messages with', keywords: 'enter cmd keyboard keys chat' },
  { id: 'open-at-login', page: 'general', label: 'Open Renshi when you log in', keywords: 'startup start login launch boot autostart routines' },
  // macOS keeps an app without a window by itself.
  ...(isMac ? [] : [{ id: 'keep-running', page: 'general', label: 'Keep running when the window is closed', keywords: 'background system tray close quit routines' } as const]),
  { id: 'keep-awake', page: 'general', label: 'Keep the computer awake while agents run', keywords: 'sleep caffeinate power' },
  { id: 'expand-tools', page: 'general', label: 'Expand tool calls', keywords: 'collapse trace' },
  { id: 'your-name', page: 'general', label: 'Your name', keywords: 'user name call me identity' },
  { id: 'feedback-email', page: 'general', label: 'Email for feedback', keywords: 'reply contact bug report send feedback address' },
  { id: 'data-sent', page: 'general', label: 'Data sent to the Renshi team', keywords: 'telemetry privacy policy analytics crash reports tracking usage data' },
  { id: 'theme', page: 'appearance', label: 'Theme', keywords: 'dark light system mode' },
  { id: 'shortcuts', page: 'shortcuts', label: 'Keyboard shortcuts', keywords: 'keys hotkeys' },
  { id: 'git-executable', page: 'git', label: 'Git', keywords: 'executable path binary install version cli override' },
  { id: 'branch-prefix', page: 'git', label: 'Branch name prefix', keywords: 'github username worktree' },
  { id: 'rename-branches', page: 'git', label: 'Name branches after the session', keywords: 'rename branch title' },
  { id: 'delete-branches', page: 'git', label: 'Delete the branch with the session', keywords: 'remove worktree cleanup' },
  { id: 'workspaces-dir', page: 'git', label: 'Separate copies folder', keywords: 'worktrees workspaces location path' },
  { id: 'repos-dir', page: 'git', label: 'Clone location', keywords: 'github repositories folder path' },
  {
    id: 'env',
    page: 'environment',
    label: 'Variables for all projects',
    keywords: 'environment variables env secrets api key token secret description global import dotenv .env'
  },
  {
    id: 'profiles',
    page: 'profiles',
    label: 'Profiles',
    keywords:
      'role profile agent persona instructions system prompt qa general functional analyst placeholder quick prompts delete none no profile no role no agent bare plain cli default make default fallback new session chat'
  },
  { id: 'settings-file', page: 'advanced', label: 'Settings file', keywords: 'json' },
  { id: 'all-apps', page: 'apps', label: 'Marketplace', description: 'Install apps and open them', keywords: 'apps install linear views keys' },
  { id: 'data-folder', page: 'advanced', label: 'Data folder', keywords: 'sessions storage' },
  { id: 'reset', page: 'advanced', label: 'Reset all settings', keywords: 'defaults' }
]

/** The searchable rows of a project's page. */
export function projectSettingRows(cwd: string): SettingEntry[] {
  const page = projectPage(cwd)
  return [
    {
      id: 'project-environments',
      page,
      label: 'Environments',
      keywords: `${cwd} staging production local app url start localhost base branch variables env default http sign-in basic auth username password htaccess`
    },
    {
      id: 'project-env',
      page,
      label: 'Variables',
      keywords: `${cwd} environment variables env secrets shared missing override import dotenv .env api key token`
    },
    {
      id: 'project-identities',
      page,
      label: 'Browser identities',
      keywords: `${cwd} browser identity sign-ins signed in login account role admin customer manage`
    },
    { id: 'project-site-views', page, label: 'Views', keywords: `${cwd} browser site views add as a view shortcut page website saved rename remove` },
    { id: 'project-tracing', page, label: 'Trace this project', keywords: `${cwd} tracing traces langfuse langsmith phoenix otel observability` },
    { id: 'project-skills', page, label: 'Skills', keywords: `${cwd} skill values parameters placeholders prompt` },
    { id: 'project-app-repo', page, label: 'App repository', keywords: `${cwd} source code application repo folder investigate` },
    { id: 'project-notes', page, label: 'Project instructions', keywords: `${cwd} testing notes instructions accounts credentials prompt` },
    { id: 'project-worktrees', page, label: 'Default for new sessions', keywords: `${cwd} project folder separate copy current branch new branch worktree checkout git branch isolate` },
    { id: 'project-setup', page, label: 'Setup script', keywords: `${cwd} install dependencies env copy` },
    { id: 'project-run', page, label: 'Run command', keywords: `${cwd} dev server start terminal` },
    { id: 'project-avatar', page, label: 'Avatar', keywords: `${cwd} avatar letters initials monogram colour color icon` },
    { id: 'project-pinned', page, label: 'Pinned', keywords: `${cwd} pin top project menu favourite favorite` },
    { id: 'project-remove', page, label: 'Remove project', keywords: `${cwd} delete forget` }
  ]
}
