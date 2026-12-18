import { createContext, useContext } from 'react'
import type { SettingsPageId } from '@/settings/page-ids'
import type { AppSkill } from '../../../features/skills/shared'

/**
 * What a settings chip in the chat (`renshi://settings/…` links, see shared/core/settings-links.ts) needs:
 * the session's project, the skills the installed apps bring, and a way to open Settings with "Back to session".
 */
export interface SettingsLinkTarget {
  /** The session's project path. */
  project: string
  /** For a skill's link to show its name. */
  appSkills: AppSkill[]
  openSettings: (page: SettingsPageId, target?: string) => void
}

export const SettingsLinkContext = createContext<SettingsLinkTarget | null>(null)

export const useSettingsLinkTarget = () => useContext(SettingsLinkContext)
