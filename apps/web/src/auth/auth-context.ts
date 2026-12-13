import { createContext, useContext } from 'react'
import type { ApiRequestOptions } from '../api/api-client'

export type AuthUser = {
  id: string
  name: string
  email: string
  role: 'USER' | 'ADMIN'
  createdAt: string
}

export type LoginCredentials = { email: string; password: string }

export type AuthSession = {
  user: AuthUser | null
  accessToken: string | null
  sessionVersion?: number
  restoreState?: 'ready' | 'checking' | 'unavailable'
  retryRestoration?: () => void
  explicitlyLoggedOut?: boolean
  login: (credentials: LoginCredentials, signal?: AbortSignal, requiredRole?: AuthUser['role']) => Promise<AuthUser>
  logout: () => void
  authenticatedRequest: <T = unknown>(path: string, options?: ApiRequestOptions) => Promise<T>
}

export const AuthContext = createContext<AuthSession | null>(null)

export function useAuth() {
  const session = useContext(AuthContext)
  if (!session) throw new Error('useAuth requires AuthProvider')
  return { ...session, isAuthenticated: Boolean(session.user && session.accessToken) }
}
