/**
 * What the Marketplace says of an app beside its name: whether it carries a license file, and whether Renshi
 * reviewed where it comes from.
 */

/** A license file at an app's root: LICENSE, LICENCE or COPYING, maybe `.md` or `.txt` (NOTICE is not a license). */
export const isLicenseFile = (name: string) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(name)

/**
 * "Not reviewed by Renshi": any app that is neither included nor the user's own, unless the user is known to publish
 * to its repository. When Renshi does not know, it says so.
 */
export const isUnreviewed = ({ own, included, canPublish }: { own: boolean; included: boolean; canPublish: boolean | undefined }) =>
  !own && !included && canPublish !== true
