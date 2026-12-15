import { NO_PROFILE_ID, allProfiles, normalizeProfiles } from '../../shared/profiles'
import type { AgentProfile } from '../../shared/core/profiles'
import type { Settings } from '../../shared/app-settings'

/** Profiles (Settings → Profiles): what a chat's agent is for (every profile gets all of the app's tools). */

/** Creates or updates a profile; names stay unique and "No profile" is not one the user defines. */
export function saveProfile(settings: Settings, profile: AgentProfile): Partial<Settings> {
  if (profile.id === NO_PROFILE_ID) throw new Error('"No profile" cannot be edited.')
  const [clean] = normalizeProfiles([profile])
  if (!clean) throw new Error('That profile is not valid.')
  const profiles = allProfiles(settings)
  const name = clean.name.toLowerCase()
  if (profiles.some((p) => p.id !== clean.id && p.name.toLowerCase() === name)) throw new Error(`A profile named "${clean.name}" already exists.`)
  const exists = profiles.some((p) => p.id === clean.id)
  return { profiles: exists ? profiles.map((p) => (p.id === clean.id ? clean : p)) : [...profiles, clean] }
}

/** Deletes a profile; when it was the default, "No profile" becomes the default (another can be picked after). */
export function deleteProfile(settings: Settings, id: string): Partial<Settings> {
  const profiles = allProfiles(settings)
  if (!profiles.some((p) => p.id === id)) throw new Error('That profile no longer exists.')
  return {
    profiles: profiles.filter((p) => p.id !== id),
    ...(settings.defaultProfile === id && { defaultProfile: NO_PROFILE_ID })
  }
}

/** The profile new sessions and chats start with when their project has none in use: a saved one or "No profile". */
export function defaultProfilePatch(settings: Settings, id: string): Partial<Settings> {
  if (id !== NO_PROFILE_ID && !allProfiles(settings).some((p) => p.id === id)) throw new Error('That profile no longer exists.')
  return { defaultProfile: id }
}
