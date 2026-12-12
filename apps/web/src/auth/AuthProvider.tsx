import type { ReactNode } from 'react'
import { AuthContext, placeholder } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  return <AuthContext.Provider value={placeholder}>{children}</AuthContext.Provider>
}
