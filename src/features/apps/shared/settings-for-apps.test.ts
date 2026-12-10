import { describe, expect, it } from 'vitest'
import { settingsForApps } from './settings-for-apps'

const settings = {
  sendWith: 'enter',
  env: [
    { key: 'GLOBAL_TOKEN', value: 'g-secret' },
    { key: 'REGION', value: 'eu', secret: false }
  ],
  projects: {
    '/p': {
      instructions: 'kept',
      env: [
        { key: 'PROJECT_TOKEN', value: 'p-secret', secret: true },
        { key: 'SITE', value: 'https://example.com', secret: false },
        // Secret in an environment below: secret everywhere.
        { key: 'ADMIN_PASSWORD', value: 'shared-default', secret: false }
      ],
      environments: [
        {
          id: 'staging',
          name: 'Staging',
          env: [
            { key: 'ADMIN_PASSWORD', value: 'e-secret' },
            { key: 'HTTP_USERNAME', value: 'tester', secret: false }
          ],
          httpSignIns: [{ id: 's', address: 'https://staging.example.com', username: 'HTTP_USERNAME', password: 'ADMIN_PASSWORD' }]
        }
      ]
    }
  }
}

describe('settingsForApps', () => {
  const read = settingsForApps(settings)

  it('blanks a secret value at every scope', () => {
    expect(read.env[0]).toEqual({ key: 'GLOBAL_TOKEN', value: '' })
    expect(read.projects['/p'].env?.[0]).toEqual({ key: 'PROJECT_TOKEN', value: '', secret: true })
    expect(read.projects['/p'].environments?.[0].env?.[0]).toEqual({ key: 'ADMIN_PASSWORD', value: '' })
  })

  it('blanks a name that is secret at another scope', () => {
    expect(read.projects['/p'].env?.[2].value).toBe('')
  })

  it('keeps the non-secret values and everything else', () => {
    expect(read.env[1].value).toBe('eu')
    expect(read.projects['/p'].env?.[1].value).toBe('https://example.com')
    expect(read.projects['/p'].environments?.[0].env?.[1].value).toBe('tester')
    expect(read.projects['/p'].environments?.[0].httpSignIns).toEqual(settings.projects['/p'].environments[0].httpSignIns)
    expect(read.projects['/p'].instructions).toBe('kept')
    expect(read.sendWith).toBe('enter')
  })

  it('leaves the settings it was given alone', () => {
    expect(settings.env[0].value).toBe('g-secret')
    expect(settings.projects['/p'].environments[0].env[0].value).toBe('e-secret')
  })
})
