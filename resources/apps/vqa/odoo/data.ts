import { fetch, server } from '@renshi/app'
import { odooClient, type Known } from './client'
import { odooTasks } from './tasks'
import type { OdooData } from './types'

/**
 * Everything the pages ask Odoo: `odoo` (types.ts's `OdooData`, every call throws an OdooError). What the app learnt
 * of this Odoo (its generation, the user) is kept by server.ts, so a page opened later asks nothing twice.
 */
const read = odooTasks(
  odooClient(fetch, {
    known: () => server.known() as Promise<Known | undefined>,
    remember: (known) => server.remember(known)
  })
)

export const odoo: OdooData = read

/** The Renshi project sessions on this Odoo project's tasks start in (remembered from the last one): `startSession`'s `project`. */
export const projectFolder = (odooProject: number | undefined): Promise<string | undefined> => (odooProject ? server.projectFolder(odooProject) : Promise.resolve(undefined))
