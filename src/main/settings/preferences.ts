import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { NotificationSound, Settings } from '../../shared/app-settings'
import { ITEM_HIGHLIGHT_COLORS, ITEM_HIGHLIGHT_MODES, ITEM_HIGHLIGHT_STYLES } from '../../features/apps/shared'

/**
 * The simple settings: one value each, no rules beyond the value's
 * own. Each one is a row of a Settings page, written with the `preference` action, and editable
 * by the agent through the generic `change_setting` tool with nothing more to add: the tool
 * lists, validates and describes them from here. Whether a key belongs here is decided in
 * src/main/tools/settings-server/access.ts, which every setting has to appear in.
 */
export interface Preference<T = unknown> {
  label: string
  /** The Settings page (`SettingsPageId`) and row (`SettingRow id`) it sits in, for links; none when no page shows it. */
  page?: string
  row?: string
  schema: z.ZodType<T>
  /** Allowed values, as the agent reads them. */
  values: string
  /** The value in words (approval lines, get_settings). Default: the JSON value. */
  show?: (value: T) => string
}

const SOUNDS = ['Glass', 'Ping', 'Pop', 'Hero', 'Submarine', 'Funk', 'Tink'] as const satisfies readonly NotificationSound[]

const folder = z
  .string()
  .refine((v) => !v.trim() || isAbsolute(v.trim()), 'Give an absolute folder path, or an empty string for the default')
  .transform((v) => v.trim())
const onOff = (v: boolean) => (v ? 'on' : 'off')

const oneOf = (values: readonly string[]) => values.map((v) => `"${v}"`).join(' | ')
const hexColor = z
  .string()
  .regex(/^#?[0-9a-fA-F]{6}$/, 'Give six hex digits, as #0d9488')
  .transform((v) => `#${v.replace('#', '').toLowerCase()}`)

const pref = <T>(p: Preference<T>) => p as Preference

export const PREFERENCES = {
  sendWith: pref({
    label: 'Send messages with',
    page: 'general',
    row: 'send-with',
    schema: z.enum(['enter', 'mod-enter']),
    values: '"enter" (Enter sends, Shift+Enter is a new line) | "mod-enter" (Cmd/Ctrl+Enter sends)',
    show: (v) => (v === 'enter' ? 'Enter' : 'Cmd/Ctrl+Enter')
  }),
  notifyOnFinish: pref({ label: 'Banner when a session finishes', page: 'notifications', row: 'notify-finish', schema: z.boolean(), values: 'true | false', show: onOff }),
  soundOnFinish: pref({ label: 'Sound when a session finishes', page: 'notifications', row: 'notify-finish', schema: z.boolean(), values: 'true | false', show: onOff }),
  notifyOnApproval: pref({ label: 'Banner when a session needs the user', page: 'notifications', row: 'notify-approval', schema: z.boolean(), values: 'true | false', show: onOff }),
  soundOnApproval: pref({ label: 'Sound when a session needs the user', page: 'notifications', row: 'notify-approval', schema: z.boolean(), values: 'true | false', show: onOff }),
  notificationSound: pref({ label: 'Sound of every notification', page: 'notifications', row: 'notification-sound', schema: z.enum(SOUNDS), values: SOUNDS.map((s) => `"${s}"`).join(' | ') }),
  openAtLogin: pref({ label: 'Open Renshi when you log in', page: 'general', row: 'open-at-login', schema: z.boolean(), values: 'true | false', show: onOff }),
  keepRunning: pref({
    label: 'Keep running when the window is closed',
    page: 'general',
    row: 'keep-running',
    schema: z.boolean(),
    values: 'true | false (Windows and Linux; macOS always does while a routine has a run to come)',
    show: onOff
  }),
  keepAwake: pref({ label: 'Keep the computer awake while agents run', page: 'general', row: 'keep-awake', schema: z.boolean(), values: 'true | false', show: onOff }),
  expandToolCalls: pref({ label: 'Expand tool calls', page: 'general', row: 'expand-tools', schema: z.boolean(), values: 'true | false', show: onOff }),
  theme: pref({ label: 'Theme', page: 'appearance', row: 'theme', schema: z.enum(['dark', 'light', 'system']), values: '"dark" | "light" | "system"' }),
  itemHighlight: pref({
    label: 'Highlight interactive items',
    page: 'appearance',
    row: 'item-highlight',
    schema: z.enum(ITEM_HIGHLIGHT_MODES),
    values: '"off" | "hover" (under the pointer) | "always" (what an app page can hand to the agent)'
  }),
  itemHighlightColor: pref({
    label: 'Highlight color',
    page: 'appearance',
    row: 'item-highlight',
    schema: z.enum(ITEM_HIGHLIGHT_COLORS),
    values: `${oneOf(ITEM_HIGHLIGHT_COLORS)} ("custom" draws itemHighlightCustomColor)`
  }),
  itemHighlightStyle: pref({ label: 'Highlight style', page: 'appearance', row: 'item-highlight', schema: z.enum(ITEM_HIGHLIGHT_STYLES), values: oneOf(ITEM_HIGHLIGHT_STYLES) }),
  itemHighlightCustomColor: pref({
    label: 'Highlight custom color',
    page: 'appearance',
    row: 'item-highlight',
    schema: hexColor,
    values: 'a hex color, as "#0d9488", drawn when itemHighlightColor is "custom" (its lightness is fitted to the theme)'
  }),
  branchPrefix: pref({
    label: 'Branch name prefix',
    page: 'git',
    row: 'branch-prefix',
    schema: z.enum(['github', 'custom', 'none']),
    values: '"github" (the GitHub username) | "custom" (customBranchPrefix) | "none"'
  }),
  customBranchPrefix: pref({ label: 'Custom branch prefix', page: 'git', row: 'branch-prefix', schema: z.string().trim(), values: 'text, used when branchPrefix is "custom"' }),
  renameBranches: pref({ label: 'Name branches after the session', page: 'git', row: 'rename-branches', schema: z.boolean(), values: 'true | false', show: onOff }),
  deleteBranches: pref({ label: 'Delete the branch with the session', page: 'git', row: 'delete-branches', schema: z.boolean(), values: 'true | false', show: onOff }),
  workspacesDir: pref({ label: 'Separate copies folder', page: 'git', row: 'workspaces-dir', schema: folder, values: 'absolute folder path; "" = ~/renshi/workspaces', show: (v) => v || 'the default (~/renshi/workspaces)' }),
  reposDir: pref({ label: 'Clone location', page: 'git', row: 'repos-dir', schema: folder, values: 'absolute folder path; "" = ~/renshi/repos', show: (v) => v || 'the default (~/renshi/repos)' }),
  bookmarksBar: pref({ label: 'Show the bookmarks bar in browsers', page: 'browser', row: 'bookmarks-bar', schema: z.boolean(), values: 'true | false', show: onOff }),
  openInApp: pref({
    label: '"Open in" app (the button at the end of the session bar that opens the session folder)',
    schema: z.string().trim(),
    values: 'the id of an installed app, as get_settings lists them',
    show: (v) => v || 'the first installed editor'
  })
} satisfies Partial<Record<keyof Settings, Preference>>

export type PreferenceKey = keyof typeof PREFERENCES

export const isPreferenceKey = (key: string): key is PreferenceKey => Object.hasOwn(PREFERENCES, key)

/** The value in words, for approval lines and get_settings. */
export function showPreference(key: PreferenceKey, value: unknown): string {
  const p = PREFERENCES[key]
  if (p.show) return p.show(value)
  return typeof value === 'string' ? value || '(empty)' : JSON.stringify(value)
}

/** The patch that sets a preference: the value validated. */
export function preferencePatch(key: string, value: unknown): Partial<Settings> {
  if (!isPreferenceKey(key)) throw new Error(`"${key}" is not a simple setting. Simple settings: ${Object.keys(PREFERENCES).join(', ')}.`)
  const p = PREFERENCES[key]
  const parsed = p.schema.safeParse(value)
  if (!parsed.success) throw new Error(`${p.label}: ${parsed.error.issues.map((i) => i.message).join('; ')}. Allowed: ${p.values}.`)
  return { [key]: parsed.data } as Partial<Settings>
}
