import { config } from 'zod'

/** zod tries `new Function` when a schema is first made, which the window's CSP refuses and reports: imported before any. */
config({ jitless: true })
