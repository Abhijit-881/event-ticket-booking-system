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
  login: (credentials: LoginCredentials) => Promise<void>
  logout: () => void
  authenticatedRequest: <T = unknown>(path: string, options?: ApiRequestOptions) => Promise<T>
}

export const placeholder: AuthSession = {
  user: null,
  accessToken: null,
  async login() {},
  logout() {},
  async authenticatedRequest() { throw new Error('Authenticated requests are not implemented') },
}

export const AuthContext = createContext<AuthSession>(placeholder)

export function useAuth() {
  return useContext(AuthContext)
}
