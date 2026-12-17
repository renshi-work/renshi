import { useEffect, useState } from 'react'
import { appKey, type AppSource, type SourceSkills } from '../../shared'
import { useSkillSettings } from '../../../skills/renderer'
import { appsClient } from '../client'
import { ignore } from '@/lib/report'

/**
 * The skills an app brings (an installation's, or those of one being built), read again as its files change (`version`)
 * and as the user's or another app's skills do, which may take the place of one. Null while unknown, and when it brings
 * none: no Skills tab then.
 */
export function useSourceSkills(source: AppSource | null, version: number | string | undefined): SourceSkills | null {
  const { skills, appSkills } = useSkillSettings()
  const key = source && appKey(source)
  const [found, setFound] = useState<{ key: string; skills: SourceSkills } | null>(null)
  useEffect(() => {
    if (!source || !key) return
    let live = true
    appsClient
      .sourceSkills(source)
      .then((read) => live && setFound({ key, skills: read }))
      .catch(ignore)
    return () => {
      live = false
    }
    // `key` names the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, skills, appSkills])
  return found && found.key === key && (found.skills.skills.length || found.skills.problems.length) ? found.skills : null
}
