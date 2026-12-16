/** An address of a document that names a file: no scheme, no web address, no place in the page itself ("a.ts:14" is one). */
export const isFileLink = (href: string | undefined): href is string => !!href && !/^(#|\/\/|[a-z][a-z\d+-]+:)/i.test(href.trim())
