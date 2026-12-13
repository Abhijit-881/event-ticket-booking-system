import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, request, type ApiRequestOptions } from '../api/api-client'
import { AuthContext, type AuthUser, type LoginCredentials } from './auth-context'
import { readStoredToken, storeToken, tokenExpiry } from './session-storage'

type VerifiedSession = { user: AuthUser; accessToken: string; expiresAt: number }
type SignedInSession = VerifiedSession & { version: number }

function authenticationFailure() {
  return new ApiError('Authentication is required.', { kind: 'http', status: 401 })
}

async function verifyStoredSession(accessToken: string, signal: AbortSignal): Promise<VerifiedSession> {
  const expiresAt = tokenExpiry(accessToken)
  if (expiresAt <= Date.now()) throw authenticationFailure()
  const profile = await request<unknown>('/api/v1/auth/me', { accessToken, signal })
  if (!profile || typeof profile !== 'object') throw authenticationFailure()
  const { id, name, email, role, createdAt } = profile as Partial<AuthUser>
  if (typeof id !== 'string' || typeof name !== 'string' || typeof email !== 'string' ||
      typeof createdAt !== 'string' || (role !== 'USER' && role !== 'ADMIN') || expiresAt <= Date.now()) {
    throw authenticationFailure()
  }
  return { user: { id, name, email, role, createdAt }, accessToken, expiresAt }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SignedInSession | null>(null)
  const [storedToken, setStoredToken] = useState(readStoredToken)
  const [restoreState, setRestoreState] = useState<'ready' | 'checking' | 'unavailable'>(storedToken === null ? 'ready' : 'checking')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [explicitlyLoggedOut, setExplicitlyLoggedOut] = useState(false)
  const currentSession = useRef<SignedInSession | null>(null)
  const sessionVersion = useRef(0)
  const loginAttempt = useRef<symbol | null>(null)
  const restoreRequest = useRef<AbortController | null>(null)

  const updateSession = useCallback((next: SignedInSession | null) => {
    currentSession.current = next
    setSession(next)
  }, [])

  const stopRestoration = useCallback(() => {
    restoreRequest.current?.abort()
    setStoredToken(null)
    setRestoreState('ready')
  }, [])

  const clearSession = useCallback(() => {
    stopRestoration()
    storeToken(null)
    updateSession(null)
  }, [stopRestoration, updateSession])

  useEffect(() => {
    if (storedToken === null) return
    const controller = new AbortController()
    restoreRequest.current = controller
    void verifyStoredSession(storedToken, controller.signal).then((verified) => {
      if (controller.signal.aborted) return
      stopRestoration()
      updateSession({ ...verified, version: ++sessionVersion.current })
    }, (error: unknown) => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        clearSession()
      } else {
        setRestoreState('unavailable')
      }
    })
    return () => controller.abort()
  }, [storedToken, restoreAttempt, clearSession, stopRestoration, updateSession])

  const expiresAt = session?.expiresAt ?? (storedToken === null ? 0 : tokenExpiry(storedToken))
  useEffect(() => {
    if (!expiresAt) return
    let timeout: ReturnType<typeof setTimeout>
    function scheduleExpiry() {
      timeout = setTimeout(() => {
        if (currentSession.current !== session) return
        if (Date.now() >= expiresAt) clearSession()
        else scheduleExpiry()
      }, Math.min(Math.max(0, expiresAt - Date.now()), 2_147_483_647))
    }
    function checkCachedDocument(event: PageTransitionEvent) {
      if (event.persisted && session && currentSession.current === session && readStoredToken() !== session.accessToken) {
        setExplicitlyLoggedOut(true)
        updateSession(null)
      }
    }
    scheduleExpiry()
    window.addEventListener('pageshow', checkCachedDocument)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('pageshow', checkCachedDocument)
    }
  }, [session, expiresAt, clearSession, updateSession])

  function retryRestoration() {
    setRestoreState('checking')
    setRestoreAttempt((attempt) => attempt + 1)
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
      const expiresAt = typeof accessToken === 'string' ? tokenExpiry(accessToken) : 0
      if (expiresAt <= Date.now() || (role !== 'USER' && role !== 'ADMIN')) {
        throw new ApiError('The API returned an invalid sign-in response.', { kind: 'http', status: 200 })
      }
      if (requiredRole && role !== requiredRole) {
        throw new ApiError('This account cannot sign in to this portal.', { kind: 'http', status: 403 })
      }
      const user = { id, name, email, role, createdAt }
      stopRestoration()
      storeToken(accessToken)
      setExplicitlyLoggedOut(false)
      updateSession({ user, accessToken, expiresAt, version: ++sessionVersion.current })
      return user
    } finally {
      if (loginAttempt.current === attempt) loginAttempt.current = null
    }
  }

  function logout() {
    loginAttempt.current = null
    setExplicitlyLoggedOut(true)
    clearSession()
  }

  async function authenticatedRequest<T = unknown>(path: string, options?: ApiRequestOptions) {
    const owner = currentSession.current
    if (!owner) throw authenticationFailure()
    if (owner.expiresAt <= Date.now()) {
      clearSession()
      throw authenticationFailure()
    }
    try {
      return await request<T>(path, { ...options, accessToken: owner.accessToken })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && currentSession.current === owner) {
        clearSession()
      }
      throw error
    }
  }

  return (
    <AuthContext.Provider value={{
      user: session?.user ?? null,
      accessToken: session?.accessToken ?? null,
      sessionVersion: session?.version,
      restoreState,
      retryRestoration,
      explicitlyLoggedOut,
      login,
      logout,
      authenticatedRequest,
    }}>
      {children}
    </AuthContext.Provider>
  )
}
