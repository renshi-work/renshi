import { useMemo } from 'react'
import { appsClient } from './client'
import { readChatgptSkills, useChatgptSkills } from './chatgpt-skills'
import { onSettingsChange, readSettings, useSettings } from '@/hooks/use-settings'
import { createStore, useStore } from '@/lib/store'
import { ignore } from '@/lib/report'
import type { AppSkill, SkillSettings } from '../shared'

/** The skills the installed apps bring, read by main from their folders: on first use, then again as apps come, change and go. */
const appSkills = createStore<AppSkill[]>([], (store) => {
  let reading = 0
  const read = () => {
    const turn = ++reading
    appsClient()
      .skills()
      .then((skills) => turn === reading && store.set(skills))
      .catch(ignore)
  }
  let apps = readSettings().apps
  onSettingsChange(() => {
    const next = readSettings().apps
    if (JSON.stringify(next) === JSON.stringify(apps)) return
    apps = next
    read()
  })
  appsClient().on('changed', read)
  read()
})

type Settings = ReturnType<typeof readSettings>

const NONE: AppSkill[] = []

const withSkills = (settings: Settings, apps: AppSkill[], chatgpt: AppSkill[] | undefined): Settings & SkillSettings => ({
  ...settings,
  appSkills: apps,
  chatgptSkills: chatgpt ?? NONE
})

/** The settings with the installed apps' and the ChatGPT account's skills: what `allSkills` and the other skill helpers read. */
export function useSkillSettings(): Settings & SkillSettings {
  const settings = useSettings()
  const apps = useStore(appSkills, (s) => s)
  const chatgpt = useChatgptSkills()?.skills
  return useMemo(() => withSkills(settings, apps, chatgpt), [settings, apps, chatgpt])
}

/** The same, for handlers and code outside React (read at call time). */
export const readSkillSettings = (): Settings & SkillSettings => withSkills(readSettings(), appSkills.get(), readChatgptSkills()?.skills)
