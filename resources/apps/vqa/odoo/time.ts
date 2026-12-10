/** Odoo's datetimes are UTC without a zone ('YYYY-MM-DD HH:MM:SS'): as ISO strings. A date stays as it is. */
export const isoOf = (odoo: string) => (/^\d{4}-\d\d-\d\d \d/.test(odoo) ? `${odoo.replace(' ', 'T')}Z` : odoo)

/** Today on this computer, 'YYYY-MM-DD'. */
export const localDay = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
