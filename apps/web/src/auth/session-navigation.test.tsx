import { act, screen, waitFor, within } from '@testing-library/react'
import { Link, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/api-client'
import { emptyEventPage } from '../events/event-test-fixtures'
import { accessToken, credentials, mockedRequest, pending, profile, renderAuth, syntheticToken } from './auth-test-helpers'

vi.mock('../api/api-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/api-client')>(),
  request: vi.fn(),
}))

const storageKey = 'incubyte.accessToken'
const path = () => screen.getByLabelText('Current path').textContent
const main = () => within(screen.getByRole('main'))
const nav = () => within(screen.getByRole('navigation', { name: 'Primary navigation' }))

function mockPortal(role: 'USER' | 'ADMIN') {
  const user = { ...profile, role }
  mockedRequest.mockImplementation(async (endpoint) => {
    if (endpoint === '/api/auth/login') return { ...user, accessToken } as never
    if (endpoint === '/api/v1/auth/me') return user as never
    if (endpoint === '/api/bookings/me') return [] as never
    if (endpoint === '/api/events') return emptyEventPage as never
    throw new Error('Unexpected API request')
  })
}

async function submit(user: ReturnType<typeof renderAuth>['user']) {
  await user.type(main().getByLabelText('Email'), credentials.email)
  await user.type(main().getByLabelText('Password'), credentials.password)
  await user.click(main().getByRole('button', { name: 'Log in' }))
}

function HistoryProbe() {
  const { state } = useLocation()
  const navigate = useNavigate()
  return <>
    <output aria-label="Return destination">{state?.from ?? ''}</output>
    <button onClick={() => navigate(-1)}>Go back</button>
  </>
}

beforeEach(() => {
  mockedRequest.mockReset()
  mockPortal('USER')
})

afterEach(() => sessionStorage.clear())

it('signs in from the unauthenticated homepage and opens the customer dashboard', async () => {
  const { user } = renderAuth('/')
  await main().findByRole('heading', { name: 'Customer Login' })
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Customer dashboard' })).toBeVisible()
  expect(path()).toBe('/dashboard')
})

it.each([
  ['USER', '/login', 'My Bookings', '/bookings', 'My bookings'],
  ['ADMIN', '/admin/login', 'Manage Events', '/admin/events', 'Manage Events'],
] as const)('restores the %s session on reload at the same protected route', async (role, loginPath, link, destination, heading) => {
  mockPortal(role)
  const first = renderAuth(loginPath)
  await submit(first.user)
  await first.user.click(await screen.findByRole('link', { name: link }))
  expect(await main().findByRole('heading', { name: heading })).toBeVisible()
  expect(path()).toBe(destination)
  first.unmount()

  mockedRequest.mockClear()
  renderAuth(destination)
  expect(await main().findByRole('heading', { name: heading })).toBeVisible()
  expect(path()).toBe(destination)
  expect(mockedRequest).toHaveBeenCalledWith('/api/v1/auth/me', expect.objectContaining({ accessToken }))
})

it.each([
  ['USER', '/login', 'My Account', '/dashboard', 'Customer dashboard'],
  ['USER', '/login', 'My Bookings', '/dashboard', 'Customer dashboard'],
  ['ADMIN', '/admin/login', 'Manage Events', '/admin', 'Admin dashboard'],
] as const)('clears the destination after %s logout from %s (link %s)', async (role, loginPath, link, dashboard, heading) => {
  mockPortal(role)
  const { user } = renderAuth(loginPath, { children: <HistoryProbe /> })
  await submit(user)
  await user.click(await screen.findByRole('link', { name: link }))
  await user.click(nav().getByRole('button', { name: 'Log out' }))
  await waitFor(() => expect(path()).toBe(loginPath))
  expect(screen.getByLabelText('Return destination')).toBeEmptyDOMElement()
  expect(sessionStorage.getItem(storageKey)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  await waitFor(() => expect(path()).toBe(loginPath))
  expect(screen.getByLabelText('Return destination')).toBeEmptyDOMElement()
  await submit(user)
  expect(await main().findByRole('heading', { name: heading })).toBeVisible()
  expect(path()).toBe(dashboard)
})

it('ignores a previously saved login destination when Back reaches it after explicit logout', async () => {
  const { user } = renderAuth('/login', {
    from: '/account',
    children: <><HistoryProbe /><Link to="/login?fresh=1">Open fresh login</Link></>,
  })
  await user.click(screen.getByRole('link', { name: 'Open fresh login' }))
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Customer dashboard' })).toBeVisible()
  await user.click(nav().getByRole('button', { name: 'Log out' }))
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  await waitFor(() => expect(screen.getByLabelText('Return destination')).toHaveTextContent('/account'))
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Customer dashboard' })).toBeVisible()
  expect(path()).toBe('/dashboard')
})

it('waits for the backend identity before deciding whether the current route permits access', async () => {
  const verification = pending<unknown>()
  sessionStorage.setItem(storageKey, accessToken)
  sessionStorage.setItem('user', JSON.stringify({ ...profile, role: 'ADMIN' }))
  mockedRequest.mockReturnValueOnce(verification.promise)
  renderAuth('/admin/events')
  expect(path()).toBe('/admin/events')
  expect(screen.getByRole('status', { name: 'Current path' })).toHaveTextContent('/admin/events')
  expect(main().getByText('Restoring your session…')).toBeVisible()
  expect(main().queryByRole('heading', { name: 'Manage Events' })).toBeNull()
  expect(mockedRequest).toHaveBeenCalledExactlyOnceWith('/api/v1/auth/me', expect.objectContaining({ accessToken }))
  await act(async () => verification.resolve(profile))
  expect(await main().findByRole('heading', { name: 'Access denied' })).toBeVisible()
})

it.each(['broken', syntheticToken(1)])('discards a malformed or expired stored token before contacting the API (%#)', async (token) => {
  sessionStorage.setItem(storageKey, token)
  renderAuth('/bookings')
  expect(await main().findByRole('heading', { name: 'Customer Login' })).toBeVisible()
  expect(sessionStorage.getItem(storageKey)).toBeNull()
  expect(mockedRequest).not.toHaveBeenCalled()
})

it('removes a stored token when the profile endpoint rejects it and preserves the genuine deep link', async () => {
  sessionStorage.setItem(storageKey, accessToken)
  mockedRequest.mockRejectedValueOnce(new ApiError('Invalid token', { kind: 'http', status: 401 }))
  const { user } = renderAuth('/bookings')
  expect(await main().findByRole('heading', { name: 'Customer Login' })).toBeVisible()
  expect(sessionStorage.getItem(storageKey)).toBeNull()
  expect(mockedRequest).toHaveBeenCalledExactlyOnceWith('/api/v1/auth/me', expect.objectContaining({ accessToken }))
  await submit(user)
  expect(await main().findByRole('heading', { name: 'My bookings' })).toBeVisible()
})

it('keeps protected content hidden after a temporary verification failure and retries in place', async () => {
  sessionStorage.setItem(storageKey, accessToken)
  mockedRequest.mockRejectedValueOnce(new ApiError('Network failed', { kind: 'network' }))
  const { user } = renderAuth('/bookings')
  expect(await main().findByRole('alert')).toHaveTextContent('Could not verify your session')
  expect(path()).toBe('/bookings')
  expect(sessionStorage.getItem(storageKey)).toBe(accessToken)
  expect(main().queryByRole('heading', { name: 'My bookings' })).toBeNull()
  await user.click(main().getByRole('button', { name: 'Retry' }))
  expect(await main().findByRole('heading', { name: 'My bookings' })).toBeVisible()
  expect(path()).toBe('/bookings')
})
