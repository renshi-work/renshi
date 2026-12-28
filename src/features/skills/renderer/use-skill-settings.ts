import { useMemo } from 'react'
import { appsClient } from './client'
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

const withAppSkills = (settings: Settings, skills: AppSkill[]): Settings & SkillSettings => ({ ...settings, appSkills: skills, chatgptSkills: [] })

/** The settings with the installed apps' skills: what `allSkills` and the other skill helpers read. */
export function useSkillSettings(): Settings & SkillSettings {
  const settings = useSettings()
  const skills = useStore(appSkills, (s) => s)
  return useMemo(() => withAppSkills(settings, skills), [settings, skills])
}

/** The same, for handlers and code outside React (read at call time). */
export const readSkillSettings = (): Settings & SkillSettings => withAppSkills(readSettings(), appSkills.get())
