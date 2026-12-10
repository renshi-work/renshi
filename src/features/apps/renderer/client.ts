/** `window.api.apps`: the apps' calls to main and their events (features/apps/shared `AppsCalls`, `AppsEvents`). */
export const appsClient = window.api.apps

/** The agent artifacts' events (features/agent-artifacts): `show` is `check_app` showing an app's preview at a page. */
export const agentArtifactsClient = window.api.agentArtifacts

/** The changes' git status (features/changes): `@renshi/app`'s deprecated `api.gitStatus` (`frame/runtime/legacy-api.ts`). */
export const changesClient = window.api.changes
