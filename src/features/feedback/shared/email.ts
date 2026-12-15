/** Looks like an email address (something@domain.tld): the form and the settings write check it the same way. */
export const looksLikeEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)
