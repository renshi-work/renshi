import { describe, expect, it } from 'vitest'
import { hostModuleId } from '@renshi/app-sdk'
import { manifestField, parsePreviewTabLink, previewTabLink, withManifestField } from './apps'

describe('names from before the rename', () => {
  it("reads an app's manifest from `renshi`, else from the legacy `vqa` field", () => {
    expect(manifestField({ renshi: { name: 'New' }, vqa: { name: 'Old' } })).toEqual({ name: 'New' })
    expect(manifestField({ vqa: { name: 'Old' } })).toEqual({ name: 'Old' })
    expect(manifestField({ name: 'pkg' })).toBeUndefined()
  })

  it('moves a legacy `vqa` field to `renshi` when the package is written back', () => {
    expect(withManifestField({ name: 'pkg', vqa: { name: 'Old' } })).toEqual({ name: 'pkg', renshi: { name: 'Old' } })
    expect(withManifestField({ renshi: { name: 'New' }, vqa: { name: 'Old' } })).toEqual({ renshi: { name: 'New' } })
  })

  it('reads `@vqa/…` imports as `@renshi/…`', () => {
    expect(hostModuleId('@vqa/ui')).toBe('@renshi/ui')
    expect(hostModuleId('@vqa/server')).toBe('@renshi/server')
    expect(hostModuleId('@renshi/app')).toBe('@renshi/app')
    expect(hostModuleId('react')).toBe('react')
  })

  it('still opens the vqa://preview links saved before the rename', () => {
    expect(previewTabLink({ artifactId: 'a 1' }, 'notifications')).toBe('renshi://preview/a%201/notifications')
    expect(parsePreviewTabLink('vqa://preview/a%201/notifications')).toEqual({ artifactId: 'a 1', tab: 'notifications' })
  })
})
