import { enc, type Client, type Op } from './client'
import { COMMENTS } from './detail'
import type { Lists } from './lists'
import { teamPath } from './metadata'
import { AdoError, type FieldInput, type Person, type Scope, type WorkItem } from './types'

/** Every change the app makes in Azure DevOps: a work item's fields and links, its rank, a comment, a new one. */

export function writes(client: Client, rows: Lists) {
  const { get, post, patch } = client

  /** Every change of a work item is a JSON Patch; Azure DevOps' rule errors come back in its words. */
  const write = (id: number, ops: Op[]) => patch(`/_apis/wit/workitems/${id}`, ops)

  /** The address a link to a work item names: built from the organization's name, else as Azure DevOps gives it. */
  async function itemUrl(id: number): Promise<string> {
    const org = (await client.me()).org
    if (org) return `https://dev.azure.com/${enc(org)}/_apis/wit/workItems/${id}`
    const url = (await get(`/_apis/wit/workitems/${id}?fields=System.Id`))?.url
    if (typeof url !== 'string') throw new AdoError('missing', `Azure DevOps did not find #${id}`)
    return url
  }

  return {
    write,
    async setState(item: WorkItem, state: string) {
      await write(item.id, [{ op: 'add', path: '/fields/System.State', value: state }])
    },
    async assign(item: WorkItem, person: Person | null) {
      await write(item.id, [{ op: 'add', path: '/fields/System.AssignedTo', value: person?.unique ?? '' }])
    },
    async setTags(item: WorkItem, tags: string[]) {
      await write(item.id, [{ op: 'add', path: '/fields/System.Tags', value: tags.join('; ') }])
    },
    /** Fields by reference name (null empties one); a rich text field in `markdown` stays Markdown. */
    async update(item: WorkItem, values: Record<string, FieldInput>, markdown: string[] = []) {
      const ops: Op[] = Object.entries(values).flatMap(([ref, value]): Op[] => [
        value === null ? { op: 'remove', path: `/fields/${ref}` } : { op: 'add', path: `/fields/${ref}`, value },
        ...(markdown.includes(ref) && value !== null ? [{ op: 'add' as const, path: `/multilineFieldsFormat/${ref}`, value: 'Markdown' }] : [])
      ])
      await write(item.id, ops)
    },
    /** Its parent link replaced, at the revision it was read at (another change in between: Azure DevOps refuses). */
    async setParent(item: WorkItem, parent: number | null) {
      const [w, url] = await Promise.all([get(`/_apis/wit/workitems/${item.id}?$expand=relations`), parent ? itemUrl(parent) : undefined])
      const rels: any[] = w.relations ?? []
      const at = rels.findIndex((r) => r.rel === 'System.LinkTypes.Hierarchy-Reverse')
      await write(item.id, [
        { op: 'test', path: '/rev', value: w.rev },
        ...(at >= 0 ? [{ op: 'remove' as const, path: `/relations/${at}` }] : []),
        ...(url ? [{ op: 'add' as const, path: '/relations/-', value: { rel: 'System.LinkTypes.Hierarchy-Reverse', url } }] : [])
      ])
    },
    async setIteration(item: WorkItem, path: string) {
      await write(item.id, [{ op: 'add', path: '/fields/System.IterationPath', value: path }])
    },
    /**
     * Between two others in the team's product backlog order (Azure DevOps works out the rank). Its Reorder Backlog Work
     * Items takes the parent "for all of the work items involved", 0 for none: the one they share, read now, else 0.
     * Unverified: what Azure DevOps does with 0 when the neighbours have parents of their own (the docs give no case).
     * `iterationPath` is left out: the docs keep it for the sprint backlog's own call.
     */
    async rank(item: WorkItem, s: Scope, between: { previous?: number; next?: number }) {
      const involved = [item.id, between.previous, between.next].filter((n): n is number => !!n)
      const parents = new Set((await rows.raw(involved, ['System.Parent'])).map((w) => w.fields?.['System.Parent'] ?? 0))
      const parentId = parents.size === 1 ? Number([...parents][0]) || 0 : 0
      await patch(`${teamPath(s)}/_apis/work/workitemsorder`, { ids: [item.id], parentId, previousId: between.previous ?? 0, nextId: between.next ?? 0 }, { version: '7.1' })
    },
    async comment(item: WorkItem, html: string) {
      await post(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/comments`, { text: html }, { version: COMMENTS })
    },
    async create(project: string, type: string, ops: Op[]): Promise<number> {
      const made = await patch(`/${enc(project)}/_apis/wit/workitems/${enc(`$${type}`)}`, ops)
      if (typeof made?.id !== 'number') throw new AdoError('other', 'Azure DevOps did not say which work item it made')
      return made.id
    }
  }
}
