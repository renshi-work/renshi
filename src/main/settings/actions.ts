import type { Settings, SettingsAction } from '../../shared/app-settings'
import { NO_PROJECT } from '../../shared/core/no-project'
import { appSettingsPatch } from '../../features/apps/main'
import { previewInstallation, previewSource } from '../../features/apps/shared'
import { preferencePatch } from './preferences'
import { editSignIn, forgetProject, projectAvatarPatch, projectFields, projectPinned, projectWorktrees, removeEnvironment, removeSignIn, saveEnvironment, saveSignIn } from './project'
import { declareProjectVariable, deleteProjectVariable, editVariable, importProjectVariables, removeVariable, setVariable } from './variables'
import { executablePatch, feedbackEmailPatch, onboardedPatch, userNamePatch } from './general'
import { defaultProfilePatch, deleteProfile, saveProfile } from './profiles'
import { deleteSkill, enableSkill, moveAppSkills, saveSkill, skillProject, skillScope, skillValues } from '../../features/skills/main'
import { notificationAlerts, removeNotificationView, saveNotificationView } from '../../features/notifications/main'
import { tracingDestination, tracingProject, tracingSet } from '../../features/tracing/main'
import { agentConnectionPatch, agentModelsPatch, defaultPermissionsPatch, loadoutPatch } from '../../features/agents/main'
import {
  addSiteView,
  configureIdentity,
  createIdentity,
  deleteIdentity,
  describeIdentity,
  identityUsed,
  moveBookmark,
  openLinksIn,
  removeBookmark,
  removeExtension,
  removeIdentity,
  removeSiteView,
  renameIdentity,
  renameSiteView,
  saveExtension,
  setBookmark,
  setExtension,
  useIdentity
} from '../../features/browsers/main'
import { getSettings, writeSettings } from './store'

/**
 * The projects there are, in the project list's order: what a first "Selected projects" or a switch off under All keeps.
 * Given by the composition root (`setProjectList`): the project list reads the settings, so they never import it.
 */
let projectPaths: () => string[] = () => []

export function setProjectList(list: () => string[]) {
  projectPaths = list
}

type Handlers = { [T in SettingsAction['type']]: (settings: Settings, action: Extract<SettingsAction, { type: T }>) => Partial<Settings> }

/** Every action's rules. A new action type has to be handled here (or the build fails). */
const HANDLERS: Handlers = {
  preference: (_s, a) => preferencePatch(a.key, a.value),
  loadout: (s, a) => loadoutPatch(s, a.loadout),
  'skill.save': (s, a) => saveSkill(s, a.skill, a.projects),
  'skill.scope': (s, a) => skillScope(s, a.id, a.all, projectPaths()),
  'skill.project': (s, a) => skillProject(s, a.id, a.project, a.on, projectPaths()),
  'skill.delete': (s, a) => deleteSkill(s, a.id),
  'skill.enable': (s, a) => enableSkill(s, a.id, a.enabled),
  'skill.values': (s, a) => skillValues(s, a.id, a.project, a.values),
  'app.save': appSettingsPatch,
  'app.rename': appSettingsPatch,
  'app.remove': (s, a) => ({ ...appSettingsPatch(s, a), ...moveAppSkills(s, a.id) }),
  'app.view.save': appSettingsPatch,
  'app.view.remove': appSettingsPatch,
  'app.view.order': appSettingsPatch,
  'app.setting': appSettingsPatch,
  'app.preinstalled': appSettingsPatch,
  'app.views.pin': appSettingsPatch,
  'app.connector.access': appSettingsPatch,
  'app.connector.agent': appSettingsPatch,
  'app.connector.off': appSettingsPatch,
  'app.connector.seen': appSettingsPatch,
  // A preview's first Install takes along what the user chose for its skills; one that is gone takes it away.
  'app.preview.save': (s, a) => {
    const source = previewSource(a.id)
    const installed = source && previewInstallation(s, source)
    return { ...appSettingsPatch(s, a), ...((installed || !a.preview) && moveAppSkills(s, a.id, installed?.id)) }
  },
  'app.preview.alerts': appSettingsPatch,
  'app.move': appSettingsPatch,
  'app.repository.save': appSettingsPatch,
  'app.repository.remove': appSettingsPatch,
  'notification.alerts': (s, a) => notificationAlerts(s, a.app, a.kind, a.patch),
  'notification.view.save': (s, a) => saveNotificationView(s, a.view),
  'notification.view.remove': (s, a) => removeNotificationView(s, a.id),
  'tracing.set': (s, a) => tracingSet(s, a.patch, projectPaths()),
  'tracing.destination': (s, a) => tracingDestination(s, a.tool, a.destination),
  'tracing.project': (s, a) => tracingProject(s, a.project, a.traced, projectPaths()) as Partial<Settings>,
  'agent-connection': (s, a) => agentConnectionPatch(s, a.provider, a.method, a.values),
  'agent-models': (s, a) => agentModelsPatch(s, a.provider, a.method, a.models),
  'default-permissions': (_s, a) => defaultPermissionsPatch(a.mode),
  'environment.save': (s, a) => saveEnvironment(s, a),
  'environment.remove': (s, a) => removeEnvironment(s, a.project, a.id),
  'sign-in.save': (s, a) => saveSignIn(s, a),
  'sign-in.edit': (s, a) => editSignIn(s, a),
  'sign-in.remove': (s, a) => removeSignIn(s, a),
  'variable.declare': (s, a) => declareProjectVariable(s, a),
  'variable.set': (s, a) => setVariable(s, a),
  'variable.edit': (s, a) => editVariable(s, a),
  'variable.remove': (s, a) => removeVariable(s, a),
  'variable.delete': (s, a) => deleteProjectVariable(s, a),
  'variable.import': (s, a) => importProjectVariables(s, a),
  'project.fields': (s, a) => projectFields(s, a.project, a.fields),
  'project.worktrees': (s, a) => projectWorktrees(s, a.project, a.separateCopy),
  'project.avatar': (s, a) => projectAvatarPatch(s, a),
  'project.pin': (s, a) => projectPinned(s, a.project, a.pinned),
  'project.forget': (s, a) => forgetProject(s, a.project),
  'user.name': (_s, a) => userNamePatch(a.name),
  'feedback.email': (_s, a) => feedbackEmailPatch(a.email),
  onboarded: () => onboardedPatch(),
  executable: (s, a) => executablePatch(s, a.tool, a.path),
  'profile.save': (s, a) => saveProfile(s, a.profile),
  'profile.delete': (s, a) => deleteProfile(s, a.id),
  'profile.default': (s, a) => defaultProfilePatch(s, a.id),
  'identity.create': (s, a) => createIdentity(s, a.name, a.project, a.description),
  'identity.rename': (s, a) => renameIdentity(s, a.id, a.name),
  'identity.configure': (s, a) => configureIdentity(s, a.id, a.settings),
  'identity.delete': (s, a) => deleteIdentity(s, a.id),
  'identity.used': (s, a) => identityUsed(s, a.id),
  'identity.use': (s, a) => useIdentity(s, a.project, a.id),
  'identity.remove': (s, a) => removeIdentity(s, a.project, a.id),
  'identity.describe': (s, a) => describeIdentity(s, a.id, a.description),
  'links.open-in': (s, a) => openLinksIn(s, a.to),
  'bookmark.set': (s, a) => setBookmark(s, a.owner, a.bookmark),
  'bookmark.remove': (s, a) => removeBookmark(s, a.owner, a.id),
  'bookmark.move': (s, a) => moveBookmark(s, a.owner, a.id, a.target, a.side),
  'extension.set': (s, a) => setExtension(s, a.identity, a.id, a.change),
  'extension.save': (s, a) => saveExtension(s, a.identity, a.extension),
  'extension.remove': (s, a) => removeExtension(s, a.identity, a.id),
  'siteView.add': (s, a) => addSiteView(s, a.project, a.view, a.index),
  'siteView.rename': (s, a) => renameSiteView(s, a.project, a.id, a.name),
  'siteView.remove': (s, a) => removeSiteView(s, a.project, a.id)
}

/** The change an action makes, without saving it (throws a readable message when refused). */
export function settingsPatch(settings: Settings, action: SettingsAction): Partial<Settings> {
  // Own keys only: the window can send any `type`, and `toString` or `constructor` is on every object.
  if (!Object.hasOwn(HANDLERS, action.type)) throw new Error(`Unknown settings action "${action.type}".`)
  const handler = HANDLERS[action.type] as (settings: Settings, action: SettingsAction) => Partial<Settings>
  const patch = handler(settings, action)
  // No project is a place, not a project: nothing (a screen, the agent's tools) ever gives it project settings.
  if (patch.projects && Object.hasOwn(patch.projects, NO_PROJECT)) throw new Error('No project has no project settings.')
  return patch
}

/**
 * The one way settings change: validates the action, saves the result and notifies the
 * listeners (the renderer, the open chats' briefings, keep-awake…). Returns the settings before
 * and after, so a caller can say what changed or undo it.
 */
export function applySettingsAction(action: SettingsAction): { before: Settings; settings: Settings } {
  const before = getSettings()
  const settings = writeSettings(settingsPatch(before, action))
  return { before, settings }
}
