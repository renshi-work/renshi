/**
 * "No project": the place of a session that belongs to no project (Create app, Edit with the agent), stored in
 * `SessionMeta.project` instead of a project's path. Never a path, safe in file names; its folder is one per session
 * under main's `noProjectDir()`.
 */
export const NO_PROJECT = 'no-project'

/** What the interface calls that place. */
export const NO_PROJECT_NAME = 'No project'

/** Whether a place (`SessionMeta.project`, a chip's value, a start's target) is No project. */
export const isNoProject = (place: unknown): place is typeof NO_PROJECT => place === NO_PROJECT
