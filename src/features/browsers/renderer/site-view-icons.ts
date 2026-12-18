import { createLucideIcon, type IconNode } from 'lucide-react'

/*
 * The address bar's site view marks (the design's): a page with a side panel, a + in it to add the page as a view, a
 * check once it is one. Lucide has neither.
 */

const PANEL: IconNode = [
  ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2', key: 'panel' }],
  ['path', { d: 'M9 3v18', key: 'side' }]
]

export const AddSiteViewIcon = createLucideIcon('add-site-view', [
  ...PANEL,
  ['path', { d: 'M13 12h5', key: 'plus-h' }],
  ['path', { d: 'M15.5 9.5v5', key: 'plus-v' }]
])

export const SiteViewOnIcon = createLucideIcon('site-view-on', [...PANEL, ['path', { d: 'm12.5 12 2 2 3.5-4', key: 'check' }]])
