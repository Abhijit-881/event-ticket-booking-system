import { useRef, useState, type ReactNode } from 'react'
import { ApiError, request, type ApiRequestOptions } from '../api/api-client'
import { AuthContext, type AuthUser, type LoginCredentials } from './auth-context'

type SignedInSession = { user: AuthUser; accessToken: string; version: number }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SignedInSession | null>(null)
  const currentSession = useRef<SignedInSession | null>(null)
  const sessionVersion = useRef(0)
  const loginAttempt = useRef<symbol | null>(null)

  function updateSession(next: SignedInSession | null) {
    currentSession.current = next
    setSession(next)
  }

  async function login(credentials: LoginCredentials, signal?: AbortSignal, requiredRole?: AuthUser['role']) {
    const attempt = Symbol()
    loginAttempt.current = attempt
    try {
      const { id, name, email, role, createdAt, accessToken } = await request<AuthUser & { accessToken: string }>(
        '/api/auth/login', { method: 'POST', body: credentials, signal },
      )
      if (loginAttempt.current !== attempt || signal?.aborted) {
        throw new ApiError('Sign-in was cancelled.', { kind: 'aborted' })
      }
      if (typeof accessToken !== 'string' || !accessToken.trim() || (role !== 'USER' && role !== 'ADMIN')) {
        throw new ApiError('The API returned an invalid sign-in response.', { kind: 'http', status: 200 })
      }
      if (requiredRole && role !== requiredRole) {
        throw new ApiError('This account cannot sign in to this portal.', { kind: 'http', status: 403 })
      }
      const user = { id, name, email, role, createdAt }
      updateSession({ user, accessToken, version: ++sessionVersion.current })
      return user
    } finally {
      if (loginAttempt.current === attempt) loginAttempt.current = null
    }
  }

  function logout() {
    loginAttempt.current = null
    updateSession(null)
  }

  async function authenticatedRequest<T = unknown>(path: string, options?: ApiRequestOptions) {
    const owner = currentSession.current
    if (!owner) {
      throw new ApiError('Authentication is required.', { kind: 'http', status: 401 })
    }
    try {
      return await request<T>(path, { ...options, accessToken: owner.accessToken })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && currentSession.current === owner) {
        updateSession(null)
      }
      throw error
    }
  }

  return (
    <AuthContext.Provider value={{
      user: session?.user ?? null,
      accessToken: session?.accessToken ?? null,
      sessionVersion: session?.version,
      login,
      logout,
      authenticatedRequest,
    }}>
      {children}
    </AuthContext.Provider>
  )
}
