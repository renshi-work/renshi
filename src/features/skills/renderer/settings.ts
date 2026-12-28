import { SparklesIcon } from 'lucide-react'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { SkillsSettings } from './SkillsSettings'

/** Settings → Skills: the library (the user's and the built-in ones), the ChatGPT account's, the installed apps'; each skill's page. */
export const skillsSettingsPage: SettingsPageEntry<'skills'> = { id: 'skills', label: 'Skills', icon: SparklesIcon, group: 'Agents & environment', Page: SkillsSettings }

/** Settings → Skills' searchable rows. The project page's "Skills" row is the project page's (core). */
export const skillsSettingRows: SettingEntry[] = [
  {
    id: 'skills',
    page: 'skills',
    label: 'Skills',
    keywords: 'skill slash command prompt instructions parameters placeholders oc library built-in builtin enable disable switch duplicate customize filter source app draft test cases artifacts'
  },
  {
    id: 'chatgpt-skills',
    page: 'skills',
    label: 'ChatGPT skills',
    description: 'Your ChatGPT account’s skills, read with Codex’s ChatGPT sign-in, for every agent.',
    keywords: 'chatgpt openai codex account sign in skills refresh read'
  }
]
