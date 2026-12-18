import { projects, setting } from '@renshi/server'

/** The choices of `branch`, for the project it is asked for. */
export const settingChoices = (id: string, project?: string) => (id === 'branch' && project ? ['main', { value: 'next', label: 'Next', hint: project.split('/').pop() }] : [])

export const seen = () => ({ greeting: setting('greeting') ?? null, drafts: setting('drafts') ?? null, branches: projects().map((p) => setting('branch', p.path) ?? null) })
