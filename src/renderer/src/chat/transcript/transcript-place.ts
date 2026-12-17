import { createContext } from 'react'

/** The session and chat a transcript is of, for rows that ask main about their own item (an app's tool's files). */
export const TranscriptPlaceContext = createContext<{ sessionId: string; chatId: string } | null>(null)
