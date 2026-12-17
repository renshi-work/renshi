import { useEffect, useState } from 'react'
import type { AppSettingChoice, AppSettingDef, AppSource } from '../../shared'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'

/** The choices of a setting: those its app declares, or those its server.ts gives, read again each time `asked` rises (0: not yet). */
export function useSettingChoices(source: AppSource, field: AppSettingDef, project: string | undefined, asked: number): { choices: AppSettingChoice[]; loading: boolean; error?: string } {
  const own = Array.isArray(field.choices) ? field.choices : undefined
  const [read, setRead] = useState<{ choices: AppSettingChoice[]; error?: string }>()
  const key = JSON.stringify([source, field.id, project])
  const ask = own ? 0 : asked
  useEffect(() => {
    if (!ask) return
    let live = true
    const [from, id, of] = JSON.parse(key) as [AppSource, string, string | null]
    appsClient.settingChoices(from, id, of ?? undefined).then(
      (choices) => live && setRead({ choices }),
      (err: unknown) => live && setRead({ choices: [], error: errorMessage(err) })
    )
    return () => {
      live = false
    }
  }, [ask, key])
  if (own) return { choices: own, loading: false }
  return { choices: read?.choices ?? [], loading: !read, ...(read?.error !== undefined && { error: read.error }) }
}
