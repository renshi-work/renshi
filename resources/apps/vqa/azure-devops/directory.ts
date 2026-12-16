import { enc, type Client } from './client'
import { each, toPerson, type Metadata } from './metadata'
import { AdoError, type Person, type Scope } from './types'

/** Who can be assigned or mentioned: teams' members, the organization's people, and searches of them. */

/** Graph's people's ids until their own is asked (`realId`). */
const GRAPH = 'graph:'

export function directory(client: Client, meta: Metadata) {
  const { get, post } = client
  const { memo } = meta

  /**
   * Every user of the organization (Graph, on Microsoft Entra ID or Microsoft accounts), kept half an hour: what a search
   * looks in by any word. Azure DevOps' own searches match the start of a display name only, and companies often write
   * it last name first ("AGARWAL Vinamra" is not found by "vin"). Up to 20 pages (several thousand people); throws
   * when the token may not read Graph. Their `id` is Graph's (`GRAPH` + descriptor) until `realId` asks for theirs.
   */
  const orgPeople = () =>
    memo('org-people', 30, async (): Promise<Person[]> => {
      const people: Person[] = []
      let next: string | undefined
      for (let page = 0; page < 20; page++) {
        const r = await client.page(`/_apis/graph/users?subjectTypes=aad,msa${next ? `&continuationToken=${enc(next)}` : ''}`, { host: 'vssps', version: '7.1-preview.1' })
        for (const u of (r.body?.value ?? []) as any[]) if (u.descriptor && u.principalName) people.push({ id: GRAPH + u.descriptor, name: String(u.displayName || u.principalName), unique: String(u.principalName) })
        next = r.next
        if (!next) break
      }
      return people
    })

  /** A person with their id in the organization, which a mention names: Graph's people get theirs asked. */
  async function realId(p: Person): Promise<Person> {
    if (!p.id.startsWith(GRAPH)) return p
    const key = await memo(`id:${p.id}`, 60, () => get(`/_apis/graph/storagekeys/${enc(p.id.slice(GRAPH.length))}`, { host: 'vssps', version: '7.1-preview.1' }))
    if (!key?.value) throw new AdoError('missing', `Azure DevOps did not find ${p.name}`)
    return { ...p, id: String(key.value) }
  }

  /**
   * Those of IdentityPicker's directory people who are in the organization, with their id there (what a mention names):
   * by their descriptors in one question, else by their address, ten at most. The others never joined: left out.
   */
  async function joined(people: any[]): Promise<Person[]> {
    if (!people.length) return []
    const descriptors = people.map((i) => i.subjectDescriptor).filter(Boolean) as string[]
    const byDescriptor = descriptors.length
      ? imsPeople((await get(`/_apis/identities?subjectDescriptors=${descriptors.map(enc).join(',')}&queryMembership=None`, { host: 'vssps' }).catch(() => null))?.value)
      : []
    const address = (i: any) => String(i.signInAddress || i.mail).toLowerCase()
    const left = people.filter((i) => !byDescriptor.some((p) => p.unique.toLowerCase() === address(i))).slice(0, 10)
    const byAddress = await each(left, async (i) => imsPeople((await get(`/_apis/identities?searchFilter=General&filterValue=${enc(address(i))}&queryMembership=None`, { host: 'vssps' }).catch(() => null))?.value))
    return [...byDescriptor, ...byAddress.flat()]
  }

  /** A project's people: the members of its teams (twenty teams at most). */
  const people = (project: string): Promise<Person[]> =>
    memo(`people:${project}`, 10, async () => {
      const teams: any[] = (await get(`/_apis/projects/${enc(project)}/teams?$top=100`)).value ?? []
      return membersOf(await each(teams.slice(0, 20), (t) => teamMembers(client, project, t.id, 500)))
    })

  /** The first `top` members of each team: who a person filter lists before anything is typed. */
  const teamPeople = (teams: Scope[], top: number): Promise<Person[]> =>
    memo(`team-people:${top}:${JSON.stringify(teams)}`, 10, async () => membersOf(await each(teams, (s) => teamMembers(client, s.project, s.team, top))))

  /**
   * People of the organization matching `text`. Azure DevOps' own pages ask IdentityPicker: its people of the
   * organization match by the start of their name ("AGARWAL Vinamra" by "ag"), those of the company's directory also by
   * first name, surname or address ("vin"), but come without their id in the organization, looked up here. The
   * documented identities search mostly matches a whole name or address. Both are asked; it fails only when both do.
   */
  async function findPeople(text: string): Promise<Person[]> {
    const picker = post(
      '/_apis/IdentityPicker/Identities',
      {
        query: text,
        identityTypes: ['user'],
        operationScopes: ['ims', 'source'],
        options: { MinResults: 40, MaxResults: 40 },
        properties: ['DisplayName', 'SignInAddress', 'Mail', 'Active', 'SubjectDescriptor']
      },
      { version: '7.1-preview.1' }
    ).then(async (r): Promise<Person[]> => {
      const all = ((r?.results ?? []) as any[]).flatMap((q) => q.identities ?? []).filter((i: any) => i.active !== false && (i.signInAddress || i.mail))
      const members = all.filter((i: any) => i.localId).map((i: any) => ({ id: String(i.localId), name: String(i.displayName ?? ''), unique: String(i.signInAddress || i.mail) }))
      return [...members, ...(await joined(all.filter((i: any) => !i.localId)))]
    })
    const identities = get(`/_apis/identities?searchFilter=General&filterValue=${enc(text)}&queryMembership=None`, { host: 'vssps' }).then((r) => imsPeople(r?.value))
    const [a, b] = await Promise.allSettled([picker, identities])
    if (a.status === 'rejected' && b.status === 'rejected') throw a.reason
    const found = [a, b].flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    return [...new Map(found.filter((p) => p.name && p.unique).map((p) => [p.unique.toLowerCase(), p])).values()]
  }

  return { orgPeople, realId, people, teamPeople, findPeople }
}

/** Identities as the documented search answers them (vssps' `_apis/identities`): people only, still active. */
const imsPeople = (identities: unknown): Person[] =>
  ((Array.isArray(identities) ? identities : []) as any[])
    .filter((i) => !i.isContainer && i.isActive !== false)
    .map((i) => ({ id: String(i.id), name: String(i.customDisplayName || i.providerDisplayName || ''), unique: String(i.properties?.Account?.$value ?? '') }))

/** A team's members, by the team's name or id. */
const teamMembers = (client: Client, project: string, team: string, top: number): Promise<any[]> =>
  client
    .get(`/_apis/projects/${enc(project)}/teams/${enc(team)}/members?$top=${top}`)
    .then((r) => r?.value ?? [])
    .catch(() => [])

/** Teams' members as people, each once, by name. Groups left out. */
function membersOf(teams: any[][]): Person[] {
  const byId = new Map<string, Person>()
  for (const m of teams.flat()) {
    const p = !m.identity?.isContainer && toPerson(m.identity)
    if (p) byId.set(p.id, p)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}
