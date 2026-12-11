import { createContext, useContext } from 'react'

export const FeedbackContext = createContext(null)

// toast(message, { tone, title }) and confirm({ title, message, confirmLabel, tone }) -> Promise<boolean>
export function useFeedback() {
  const ctx = useContext(FeedbackContext)
  if (!ctx) throw new Error('useFeedback must be used inside FeedbackProvider')
  return ctx
}
