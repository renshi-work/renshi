import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as jsxRuntime from 'react/jsx-runtime'
import * as ReactRouter from 'react-router'
import { createElement, type ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import { hostModuleId, type HostModuleId, type UiModule } from '@renshi/app-sdk'
import type * as Kit from '../kit/app-kit'

/** The kit (`@renshi/ui`) as an app gets it. */
export type AppKit = typeof Kit

/** An app's compiled module (main's build): a function of the host's `require`. */
export type AppBundle = { default: (require: (id: string) => unknown) => AppExports }
type AppExports = { routes?: RouteObject[]; default?: ComponentType; View?: ComponentType }

/**
 * The app's own file (`app.js`, `app.css`) on the page's origin, `page` being the document's URL: an `import('/app.js')`
 * written in a kit module would resolve against the kit's origin, where it is not.
 */
export const appAsset = (file: string, build: string, page: string) => new URL(`/${file}?build=${encodeURIComponent(build)}`, page).href

/** The host modules an app may import only when it does (each a chunk of its own). */
export const OPTIONAL_MODULES = ['recharts', 'date-fns'] as const

/** The host modules that load as chunks of their own: the kit and icons always, recharts / date-fns for an app using them. */
export interface HostCode {
  kit: AppKit
  icons: unknown
  charts?: unknown
  dates?: unknown
}

/** Loads the host modules' chunks (`uses`: the optional ones the app imports). */
export async function loadHostCode(uses: (id: (typeof OPTIONAL_MODULES)[number]) => boolean): Promise<HostCode> {
  const [kit, icons, charts, dates] = await Promise.all([
    import('../kit/app-kit'),
    import('@/lib/lucide'),
    uses('recharts') ? import('recharts') : undefined,
    uses('date-fns') ? import('date-fns') : undefined
  ])
  return { kit, icons, ...(charts && { charts }), ...(dates && { dates }) }
}

/**
 * The app's `require`: every module of HOST_MODULES (@renshi/app-sdk) it gives, each built `satisfies` its SDK interface:
 * Renshi's own React, React Router, `@renshi/ui`, `@renshi/app` (this page's), lucide, and recharts / date-fns when loaded.
 */
export function hostRequire({ kit, icons, charts, dates }: HostCode, appModule: unknown): (id: string) => unknown {
  const modules: Partial<Record<HostModuleId, unknown>> = {
    react: React,
    'react/jsx-runtime': jsxRuntime,
    'react/jsx-dev-runtime': jsxRuntime,
    'react-dom': ReactDOM,
    'react-dom/client': ReactDOMClient,
    'react-router': ReactRouter,
    'react-router-dom': ReactRouter,
    '@renshi/ui': kit satisfies UiModule,
    '@renshi/app': appModule,
    '@renshi/inbox': appModule,
    'lucide-react': icons,
    ...(charts !== undefined && { recharts: charts }),
    ...(dates !== undefined && { 'date-fns': dates })
  }
  return (id: string) => {
    // A legacy `@vqa/…` id (an app written before the rename) is read as `@renshi/…`.
    const name = hostModuleId(id)
    if (name in modules) return modules[name as HostModuleId]
    throw new Error(`"${id}" is not available: add it to the app's package.json (dependencies).`)
  }
}

/** The app's routes: its `routes`, else its default-exported component as a one-page app. */
export function appRoutes(bundle: AppBundle, require: (id: string) => unknown): RouteObject[] {
  const exports = bundle.default(require)
  const Component = exports.default ?? exports.View
  const routes = Array.isArray(exports.routes) ? exports.routes : typeof Component === 'function' ? [{ path: '*', element: createElement(Component) }] : undefined
  if (!routes) throw new Error('app.tsx exports no routes: `export const routes: RouteObject[] = [...]`.')
  return routes
}
