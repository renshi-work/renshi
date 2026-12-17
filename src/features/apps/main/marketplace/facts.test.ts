import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isLicenseFile, isUnreviewed } from './facts'

describe('isLicenseFile', () => {
  it('takes LICENSE, LICENCE and COPYING, as .md or .txt too, whatever the case', () => {
    for (const name of ['LICENSE', 'licence.md', 'COPYING.txt', 'License.txt']) expect(isLicenseFile(name)).toBe(true)
  })

  it('leaves out NOTICE and other files', () => {
    for (const name of ['NOTICE', 'LICENSE.pdf', 'LICENSES', 'my-license', 'pages/LICENSE']) expect(isLicenseFile(name)).toBe(false)
  })
})

describe('isUnreviewed', () => {
  it('never says it of the included apps nor of the user’s own', () => {
    expect(isUnreviewed({ own: true, included: false, canPublish: undefined })).toBe(false)
    expect(isUnreviewed({ own: false, included: true, canPublish: undefined })).toBe(false)
  })

  it('says it of a repository app unless the user is known to publish there', () => {
    expect(isUnreviewed({ own: false, included: false, canPublish: true })).toBe(false)
    expect(isUnreviewed({ own: false, included: false, canPublish: false })).toBe(true)
    expect(isUnreviewed({ own: false, included: false, canPublish: undefined })).toBe(true)
  })
})

describe('the included apps', () => {
  const dir = join(__dirname, '../../../../../resources/apps/vqa')
  it('are published by Neocap SRL under a license', () => {
    const names = readdirSync(dir)
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) {
      const pkg = JSON.parse(readFileSync(join(dir, name, 'package.json'), 'utf8'))
      expect(pkg.author).toBe('Neocap SRL')
      expect(pkg.license).toEqual(expect.any(String))
    }
  })
})
