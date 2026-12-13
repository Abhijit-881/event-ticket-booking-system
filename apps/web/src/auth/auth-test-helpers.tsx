/* eslint-disable react-refresh/only-export-components -- Test fixtures do not participate in Fast Refresh. */
import type { ReactNode } from 'react'
import { AuthProvider } from './AuthProvider'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { vi } from 'vitest'
import { request } from '../api/api-client'
import { emptyEventPage } from '../events/event-test-fixtures'
import { AppRoutes } from '../routes/AppRoutes'
import { AuthContext, useAuth, type AuthSession, type AuthUser } from './auth-context'

export const credentials = { email: 'reviewer@example.invalid', password: 'Synthetic-Password' }
export const profile: AuthUser = {
  id: '4501cf58-2e68-4031-a606-0a5b0d1c3363',
  name: 'Example Reviewer',
  email: credentials.email,
  role: 'USER',
  createdAt: '2030-04-01T12:00:00.000Z',
}
export function syntheticToken(expiresAt = Date.parse('2100-01-01T00:00:00Z') / 1000, signature = 'fixture') {
  return btoa('{"alg":"HS256"}').replace(/=+$/, '') + '.' +
    btoa(JSON.stringify({ sub: profile.id, exp: expiresAt })).replace(/=+$/, '') + '.' + signature
}

export const accessToken = syntheticToken()
export const mockedRequest = vi.mocked(request)

function LocationProbe() {
  const location = useLocation()
  return <output aria-label="Current path">{location.pathname}{location.search}</output>
}

function SessionProbe() {
  const session = useAuth()
  return <output aria-label="Current session">{JSON.stringify(session)}</output>
}

export function readSession() {
  return JSON.parse(screen.getByLabelText('Current session').textContent ?? '')
}

export function renderAuth(path: string, options: { from?: string; role?: AuthUser['role']; probe?: boolean; children?: ReactNode } = {}) {
  const body = <><AppRoutes /><LocationProbe />{options.probe && <SessionProbe />}{options.children}</>
  const session: AuthSession | null = options.role ? {
    user: { ...profile, role: options.role },
    accessToken,
    login: vi.fn(),
    logout: vi.fn(),
    async authenticatedRequest<T>(path: string) {
      if (path === '/api/bookings/me') return [] as T
      if (path !== '/api/events') throw new Error('Unexpected protected API request')
      return emptyEventPage as T
    },
  } : null

  return {
    user: userEvent.setup(),
    ...render(
      <MemoryRouter initialEntries={[{ pathname: path, state: { from: options.from } }]}>
        {session ? <AuthContext.Provider value={session}>{body}</AuthContext.Provider>
          : <AuthProvider>{body}</AuthProvider>}
      </MemoryRouter>,
    ),
  }
}

export function pending<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
