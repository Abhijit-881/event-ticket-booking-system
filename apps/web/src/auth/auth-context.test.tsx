import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/api-client'
import { AuthProvider } from './AuthProvider'
import { useAuth, type AuthSession, type AuthUser } from './auth-context'
import { accessToken, credentials, mockedRequest, pending, profile } from './auth-test-helpers'

vi.mock('../api/api-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/api-client')>(),
  request: vi.fn(),
}))

beforeEach(() => {
  mockedRequest.mockReset()
  mockedRequest.mockRejectedValue(new Error('Unexpected API request'))
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.cookie = 'accessToken=; Max-Age=0; Path=/'
})

function renderSession() {
  return renderHook(useAuth, { wrapper: AuthProvider })
}

function httpError(status: number) {
  return new ApiError('Synthetic HTTP error', { kind: 'http', status })
}

it('starts anonymously even when browser storage contains a fabricated session', () => {
  const forged = JSON.stringify({ user: { ...profile, role: 'ADMIN' }, accessToken })
  for (const storage of [localStorage, sessionStorage]) {
    storage.setItem('auth', forged)
    storage.setItem('accessToken', accessToken)
    storage.setItem('user', JSON.stringify(profile))
  }
  document.cookie = 'accessToken=' + accessToken + '; Path=/'

  const { result } = renderSession()
  expect(result.current).toMatchObject({ user: null, accessToken: null })
  expect(mockedRequest).not.toHaveBeenCalled()
})

it.each(['USER', 'ADMIN'] as const)('keeps the %s profile and token only in memory', async (role) => {
  const user: AuthUser = { ...profile, role }
  const storageWrite = vi.spyOn(Storage.prototype, 'setItem')
  const cookieWrite = vi.spyOn(Document.prototype, 'cookie', 'set')
  mockedRequest.mockResolvedValueOnce({ ...user, accessToken })
  const { result, unmount } = renderSession()

  await act(async () => result.current.login(credentials))
  expect(result.current.user).toEqual(user)
  expect(result.current.accessToken).toBe(accessToken)
  expect(JSON.stringify(result.current)).not.toContain(credentials.password)
  expect(storageWrite).not.toHaveBeenCalled()
  expect(cookieWrite).not.toHaveBeenCalled()

  unmount()
  expect(renderSession().result.current).toMatchObject({ user: null, accessToken: null })
})

it('passes the current bearer token through the API client and clears state on logout', async () => {
  mockedRequest.mockResolvedValueOnce({ ...profile, accessToken }).mockResolvedValueOnce(profile)
  const { result } = renderSession()
  await act(async () => result.current.login(credentials))

  await expect(result.current.authenticatedRequest('/api/v1/auth/me')).resolves.toEqual(profile)
  expect(mockedRequest).toHaveBeenLastCalledWith('/api/v1/auth/me', expect.objectContaining({ accessToken }))
  act(() => result.current.logout())
  expect(result.current).toMatchObject({ user: null, accessToken: null })
})

it.each([401, 403])('preserves the API error and applies the correct session policy for HTTP %i', async (status) => {
  mockedRequest.mockResolvedValueOnce({ ...profile, accessToken })
  const { result } = renderSession()
  await act(async () => result.current.login(credentials))
  expect(result.current.accessToken).toBe(accessToken)

  const error = httpError(status)
  mockedRequest.mockRejectedValueOnce(error)
  await act(async () => {
    await expect(result.current.authenticatedRequest('/api/bookings/me')).rejects.toBe(error)
  })
  expect(result.current).toMatchObject(status === 401
    ? { user: null, accessToken: null }
    : { user: profile, accessToken })
})

it('does not restore an authenticated session when a login response arrives after logout', async () => {
  const delayed = pending<unknown>()
  mockedRequest.mockReturnValueOnce(delayed.promise)
  const { result } = renderSession()
  let login!: ReturnType<AuthSession['login']>
  act(() => { login = result.current.login(credentials) })
  expect(mockedRequest).toHaveBeenCalledTimes(1)
  act(() => result.current.logout())

  await act(async () => {
    delayed.resolve({ ...profile, accessToken })
    await login.catch(() => {})
  })
  expect(result.current).toMatchObject({ user: null, accessToken: null })
})

it('does not let an earlier session’s late 401 clear a newer session', async () => {
  mockedRequest.mockResolvedValueOnce({ ...profile, accessToken })
  const { result } = renderSession()
  await act(async () => result.current.login(credentials))
  expect(result.current.accessToken).toBe(accessToken)

  const delayed = pending<unknown>()
  mockedRequest.mockReturnValueOnce(delayed.promise)
  const request = result.current.authenticatedRequest('/api/bookings/me')
  const error = httpError(401)
  const rejection = expect(request).rejects.toBe(error)
  const nextToken = 'new-synthetic-access-token'
  act(() => result.current.logout())
  mockedRequest.mockResolvedValueOnce({ ...profile, accessToken: nextToken })
  await act(async () => result.current.login(credentials))
  expect(result.current.accessToken).toBe(nextToken)

  await act(async () => {
    delayed.reject(error)
    await rejection
  })
  expect(result.current).toMatchObject({ user: profile, accessToken: nextToken })
})

it('keeps the newer login when an earlier attempt resolves last', async () => {
  const first = pending<unknown>()
  const second = pending<unknown>()
  mockedRequest.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const { result } = renderSession()

  const nextToken = 'newer-synthetic-access-token'
  let earlier!: ReturnType<AuthSession['login']>
  let later!: ReturnType<AuthSession['login']>
  act(() => {
    earlier = result.current.login(credentials)
    later = result.current.login(credentials)
  })
  const superseded = expect(earlier).rejects.toMatchObject({ kind: 'aborted' })
  expect(mockedRequest).toHaveBeenCalledTimes(2)

  await act(async () => {
    second.resolve({ ...profile, accessToken: nextToken })
    await later
  })
  expect(result.current).toMatchObject({ user: profile, accessToken: nextToken })

  await act(async () => {
    first.resolve({ ...profile, role: 'ADMIN', accessToken })
    await superseded
  })
  expect(result.current).toMatchObject({ user: profile, accessToken: nextToken })
})

it('does not sign in when a cancelled login still returns a response', async () => {
  const response = pending<unknown>()
  const controller = new AbortController()
  mockedRequest.mockReturnValueOnce(response.promise)
  const { result } = renderSession()

  let login!: ReturnType<AuthSession['login']>
  act(() => { login = result.current.login(credentials, controller.signal) })
  const cancelled = expect(login).rejects.toMatchObject({ kind: 'aborted' })
  expect(mockedRequest).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
    signal: controller.signal,
  }))

  await act(async () => {
    controller.abort()
    response.resolve({ ...profile, accessToken })
    await cancelled
  })
  expect(result.current).toMatchObject({ user: null, accessToken: null })
})
