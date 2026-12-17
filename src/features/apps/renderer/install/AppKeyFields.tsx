import { isSecretKey, keyHostLabels, parseHostPattern, siteOf, type AppKeyDef } from '../../shared'
import { FieldDescription } from '@renshi/design/components/field'
import { AppKeyField } from './AppKeyField'
import type { AppKeysForm } from './use-app-keys'
import { keyRefusedLine, secretWord } from '../apps'

/**
 * Every key an app asks for that the form shows, in its order. Keys checked together have one refusal, under the one
 * the check names, else the secret one; the app's `describeKeys` adds its hints, its problem, numbered steps and one
 * line under them.
 */
export function AppKeyFields({ form, placeholder, autoFocus }: { form: AppKeysForm; /** A secret key's. */ placeholder: (def: AppKeyDef) => string; autoFocus?: boolean }) {
  const { defs, shown, refused, refusedLines, described } = form
  const several = defs.some((def) => !isSecretKey(def))
  const firstBlank = shown.find((def) => !form.text(def))
  // Refused with a key that is not asked for here: said under the last one.
  const last = refused.length > 0 && !shown.some((def) => refused.includes(def.name)) ? shown.at(-1) : undefined
  // Where each secret goes, the site (or mail server) as typed: entering a key is where the user agrees to it.
  const site = (name: string) => {
    const field = defs.find((def) => def.name === name)
    if (!field) return undefined
    return field.format === 'site' ? siteOf(form.text(field)) : form.text(field).trim() || undefined
  }
  // A secret going only to mail servers nobody typed or found yet: no line until there is one to name.
  const unknownServers = (def: AppKeyDef) =>
    !!def.hosts?.length &&
    def.hosts.every((host) => {
      const pattern = parseHostPattern(host)
      return 'kind' in pattern && pattern.kind === 'mail' && 'key' in pattern && !site(pattern.key) && !shown.some((d) => d.name === pattern.key)
    })
  const refusal = (def: AppKeyDef) =>
    refused.includes(def.name)
      ? (refusedLines[def.name] ?? keyRefusedLine(def, false, shown))
      : def === last
        ? (refusedLines[refused[0]] ?? keyRefusedLine({ name: refused[0], service: def.service }, false))
        : described?.problem?.key === def.name
          ? described.problem.line
          : undefined
  return (
    <>
      {shown.map((def) => (
        <AppKeyField
          key={def.name}
          def={def}
          value={form.text(def)}
          refused={refusal(def)}
          placeholder={!isSecretKey(def) ? def.placeholder : form.kept(def) ? '••••••••••••' : placeholder(def)}
          linkLabel={several && secretWord(def) === 'token' ? 'Create a token' : 'Get a key'}
          goesTo={unknownServers(def) ? undefined : keyHostsLine(def, site)}
          hint={described?.hints?.[def.name]}
          label={described?.labels?.[def.name]}
          link={described?.links?.[def.name]}
          choices={form.choices(def)}
          autoFocus={autoFocus && def === firstBlank}
          onChange={(text) => form.set(def, text)}
        />
      ))}
      {!!described?.steps?.length && (
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
          {described.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      {described?.line && <FieldDescription>{described.line}</FieldDescription>}
    </>
  )
}

/** "api.linear.app, mcp.linear.app": where a secret key goes; undefined for a plain one or one with no hosts. */
export function keyHostsLine(def: AppKeyDef, site?: (name: string) => string | undefined): string | undefined {
  if (!isSecretKey(def) || !def.hosts?.length) return undefined
  return keyHostLabels(def.hosts, site).join(', ') || undefined
}
