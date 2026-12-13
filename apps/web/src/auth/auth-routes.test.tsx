import { act, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserEvent } from '@testing-library/user-event'
import { ApiError } from '../api/api-client'
import { emptyEventPage, eventFixture } from '../events/event-test-fixtures'
import { useAuth } from './auth-context'
import { accessToken, credentials, mockedRequest, pending, profile, readSession, renderAuth } from './auth-test-helpers'

vi.mock('../api/api-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/api-client')>(),
  request: vi.fn(),
}))

beforeEach(() => {
  mockedRequest.mockReset()
  mockedRequest.mockImplementation(async (path) => {
    if (path === '/api/bookings/me') return [] as never
    if (path === '/api/events') return emptyEventPage as never
    if (path === '/api/v1/events/' + detailEvent.id) return detailEvent as never
    if (path === '/api/v1/events/example-id') return eventFixture('example-id') as never
    throw new Error('Unexpected API request')
  })
})

const detailEvent = eventFixture('a98c2e9c-b85c-4b64-bd97-c08f435edcde')
const loginResult = { ...profile, accessToken }
const field = (name: string) => screen.getByLabelText(name, { exact: false })
const path = () => screen.getByLabelText('Current path')
const submit = (label: string) => screen.getByRole('button', { name: label })
const heading = (name: string) => screen.getByRole('heading', { level: 1, name })

async function fill(user: UserEvent, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    if (value) await user.type(field(label), value)
  }
}

it.each(['/login', '/admin/login'])('reveals and masks the password by keyboard on %s without submitting the form', async (route) => {
  const { user } = renderAuth(route)
  const password = screen.getByLabelText('Password')
  await user.type(password, credentials.password)
  expect(password).toHaveAttribute('type', 'password')

  await user.tab()
  expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(password).toHaveAttribute('type', 'text')
  expect(password).toHaveValue(credentials.password)

  expect(screen.getByRole('button', { name: 'Hide password' })).toHaveFocus()
  await user.keyboard(' ')
  expect(password).toHaveAttribute('type', 'password')
  expect(password).toHaveValue(credentials.password)
  expect(mockedRequest).not.toHaveBeenCalled()
})

describe('registration', () => {
  const fields = { name: profile.name, ...credentials }

  it('renders accessible name, email and masked password inputs', () => {
    renderAuth('/register')
    expect(field('name')).toBeVisible()
    expect(field('email')).toHaveAttribute('type', 'email')
    expect(field('password')).toHaveAttribute('type', 'password')
  })

  it.each([
    { name: '', email: '', password: '' },
    { ...fields, name: '' },
    { ...fields, email: 'invalid-email' },
    { ...fields, password: '1234567' },
    { ...fields, password: '\u00E9'.repeat(37) },
  ])('blocks invalid registration values %# before calling the API', async (values) => {
    const { user } = renderAuth('/register')
    await fill(user, values)
    await user.click(submit('Create account'))
    expect(mockedRequest).not.toHaveBeenCalled()
    expect(path()).toHaveTextContent(/^\/register$/)
  })

  it('submits the documented payload once, redirects to login and leaves the session anonymous', async () => {
    const response = pending<typeof profile>()
    mockedRequest.mockReturnValueOnce(response.promise)
    const { user } = renderAuth('/register', { probe: true })
    const values = { ...fields, password: '\u00E9'.repeat(36) }
    await fill(user, values)

    const button = submit('Create account')
    await user.click(button)
    expect(mockedRequest.mock.calls[0]).toMatchObject([
      '/api/auth/register', { method: 'POST', body: values },
    ])
    expect(button).toBeDisabled()
    await user.click(button)
    expect(mockedRequest).toHaveBeenCalledTimes(1)

    await act(async () => response.resolve(profile))
    expect(await screen.findByRole('heading', { level: 1, name: 'Customer Login' })).toBeVisible()
    expect(path()).toHaveTextContent(/^\/login$/)
    expect(readSession()).toMatchObject({ user: null, accessToken: null })
  })

  it.each([
    [409, 'Email is already registered', /email.*(already|in use)/i],
    [400, 'email must be an email', /email/i],
    [429, 'Synthetic private diagnostic', /too many|try again later/i],
  ] as const)('shows safe feedback for registration HTTP %i', async (status, message, feedback) => {
    mockedRequest.mockRejectedValueOnce(new ApiError(message, {
      kind: 'http', status, messages: status === 400 ? [message] : undefined,
    }))
    const { user } = renderAuth('/register', { probe: true })
    await fill(user, fields)
    await user.click(submit('Create account'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(feedback)
    expect(alert).not.toHaveTextContent('Synthetic private diagnostic')
    expect(readSession()).toMatchObject({ user: null, accessToken: null })
    expect(path()).toHaveTextContent(/^\/register$/)
  })
})

describe('login', () => {
  it('renders accessible email and masked password inputs', () => {
    renderAuth('/login')
    expect(field('email')).toHaveAttribute('type', 'email')
    expect(field('password')).toHaveAttribute('type', 'password')
  })

  it.each([
    { email: '', password: credentials.password },
    { email: credentials.email, password: '' },
    { email: 'invalid-email', password: credentials.password },
  ])('blocks invalid login values %# before calling the API', async (values) => {
    const { user } = renderAuth('/login')
    await fill(user, values)
    await user.click(submit('Log in'))
    expect(mockedRequest).not.toHaveBeenCalled()
    expect(path()).toHaveTextContent(/^\/login$/)
  })

  it('submits credentials once during a pending login and redirects to the dashboard with the new session', async () => {
    const response = pending<typeof loginResult>()
    mockedRequest.mockReturnValueOnce(response.promise)
    const { user } = renderAuth('/login', { probe: true })
    await fill(user, credentials)

    const button = submit('Log in')
    await user.click(button)
    expect(mockedRequest.mock.calls[0]).toMatchObject([
      '/api/auth/login', { method: 'POST', body: credentials },
    ])
    expect(button).toBeDisabled()
    await user.click(button)
    expect(mockedRequest).toHaveBeenCalledTimes(1)

    await act(async () => response.resolve(loginResult))
    expect(heading('Customer dashboard')).toBeVisible()
    expect(path()).toHaveTextContent(/^\/dashboard$/)
    expect(readSession()).toMatchObject({ user: profile, accessToken })
  })

  it('returns to the protected bookings page after a successful login', async () => {
    mockedRequest.mockResolvedValueOnce(loginResult)
    const { user } = renderAuth('/bookings')

    await screen.findByRole('heading', { level: 1, name: 'Customer Login' })
    await fill(user, credentials)
    await user.click(submit('Log in'))

    await waitFor(() => expect(path()).toHaveTextContent(/^\/bookings$/))
    expect(heading('My bookings')).toBeVisible()
  })

  it('preserves a protected bookings return path with a trailing slash', async () => {
    mockedRequest.mockResolvedValueOnce(loginResult)
    const { user } = renderAuth('/bookings/')

    await screen.findByRole('heading', { level: 1, name: 'Customer Login' })
    await fill(user, credentials)
    await user.click(submit('Log in'))

    await waitFor(() => expect(path().textContent).toBe('/bookings/'))
    expect(heading('My bookings')).toBeVisible()
    await waitFor(() => expect(mockedRequest).toHaveBeenCalledWith('/api/bookings/me', expect.objectContaining({ accessToken })))
  })

  it.each(['', '/'])('returns to an event detail link after signing in to book (suffix "%s")', async (suffix) => {
    const destination = '/events/' + detailEvent.id + suffix
    const { user } = renderAuth(destination)

    await user.click(await screen.findByRole('link', { name: 'Sign in to book tickets' }))
    mockedRequest.mockResolvedValueOnce(loginResult)
    await fill(user, credentials)
    await user.click(submit('Log in'))

    await waitFor(() => expect(path().textContent).toBe(destination))
    expect(await screen.findByRole('heading', { level: 1, name: detailEvent.name })).toBeVisible()
    expect(screen.getByLabelText('Ticket quantity')).toBeVisible()
  })

  it.each(['/events/%ZZ', '/events/../bookings', '/admin/events/folder%2Fitem/edit'])(
    'continues to reject malformed return paths (%s)',
    async (from) => {
      mockedRequest.mockResolvedValueOnce(loginResult)
      const { user } = renderAuth('/login', { from })
      await fill(user, credentials)
      await user.click(submit('Log in'))

      await waitFor(() => expect(path().textContent).toBe('/dashboard'))
      expect(heading('Customer dashboard')).toBeVisible()
    },
  )

  it('does not bypass ADMIN authorization when login originated on an admin page', async () => {
    mockedRequest.mockResolvedValueOnce(loginResult)
    const { user } = renderAuth('/admin')

    await screen.findByRole('heading', { level: 1, name: 'Admin Login' })
    await fill(user, credentials)
    await user.click(submit('Log in'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid administrator credentials.')
    expect(path().textContent).toBe('/admin/login')
    expect(mockedRequest).toHaveBeenCalledTimes(1)
  })

  it.each(['https://other.example.invalid/', '//other.example.invalid/', '/\\other.example.invalid/'])(
    'falls back to the customer dashboard after login with an unsafe return path (%s)',
    async (from) => {
      mockedRequest.mockResolvedValueOnce(loginResult)
      const { user } = renderAuth('/login', { from })
      await fill(user, credentials)
      await user.click(submit('Log in'))
      await waitFor(() => expect(path()).toHaveTextContent(/^\/dashboard$/))
      expect(heading('Customer dashboard')).toBeVisible()
    },
  )

  it.each([
    [401, /invalid.*(credentials|email|password)|incorrect/i],
    [429, /too many|try again later/i],
  ] as const)('shows safe login feedback on HTTP %i without creating a session', async (status, feedback) => {
    mockedRequest.mockRejectedValueOnce(new ApiError('Synthetic private diagnostic', { kind: 'http', status }))
    const { user } = renderAuth('/login', { probe: true })
    await fill(user, credentials)
    await user.click(submit('Log in'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(feedback)
    expect(alert).not.toHaveTextContent('Synthetic private diagnostic')
    expect(readSession()).toMatchObject({ user: null, accessToken: null })
    expect(path()).toHaveTextContent(/^\/login$/)
  })

  it('does not display a network alert for an aborted login', async () => {
    const response = pending<typeof loginResult>()
    mockedRequest.mockReturnValueOnce(response.promise)
    const { user } = renderAuth('/login')
    await fill(user, credentials)
    await user.click(submit('Log in'))
    expect(mockedRequest).toHaveBeenCalledTimes(1)
    await act(async () => response.reject(new ApiError('Cancelled', { kind: 'aborted' })))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(submit('Log in')).toBeEnabled()
  })
})

describe('route access and navigation', () => {
  const adminPages = [
    ['/admin', 'Admin dashboard'],
    ['/admin/events/new', 'Create event'],
    ['/admin/events/example-id/edit', 'Edit event'],
  ] as const
  const userPages = [['/events', 'Events'], ['/bookings', 'My bookings']] as const

  it.each([...userPages, ...adminPages])('requires a session for %s', async (route) => {
    renderAuth(route)
    const admin = route.startsWith('/admin')
    expect(await screen.findByRole('heading', { level: 1, name: admin ? 'Admin Login' : 'Customer Login' })).toBeVisible()
    expect(path().textContent).toBe(admin ? '/admin/login' : '/login')
  })

  it.each(userPages)('allows USER access to %s', (route, title) => {
    renderAuth(route, { role: 'USER' })
    expect(heading(title)).toBeVisible()
  })

  it.each(adminPages)('redirects USER access to %s to the unauthorized page', async (route) => {
    renderAuth(route, { role: 'USER' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible()
    expect(path()).toHaveTextContent(/^\/unauthorized$/)
  })

  it.each(adminPages)('allows ADMIN access to %s', (route, title) => {
    renderAuth(route, { role: 'ADMIN' })
    expect(heading(title)).toBeVisible()
  })

  it.each([
    ['/login', 'Customer Login'], ['/register', 'Create account'], ['/unauthorized', 'Access denied'],
    ['/unknown-page', 'Page not found'], ['/events/' + detailEvent.id, detailEvent.name],
  ])('allows anonymous access to %s', async (route, title) => {
    renderAuth(route)
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeVisible()
    if (route.startsWith('/events/')) {
      expect(mockedRequest).toHaveBeenCalledWith('/api/v1/events/' + detailEvent.id, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    }
  })

  const nav = () => within(screen.getByRole('navigation', { name: 'Primary navigation' }))

  it('offers login and registration to anonymous visitors', () => {
    renderAuth('/login')
    expect(nav().getByRole('link', { name: 'Log in' })).toBeVisible()
    expect(nav().getByRole('link', { name: 'Create account' })).toBeVisible()
    expect(nav().queryByRole('button', { name: /log out/i })).not.toBeInTheDocument()
    expect(nav().queryByRole('link', { name: /admin/i })).not.toBeInTheDocument()
  })

  it.each(['USER', 'ADMIN'] as const)('offers the appropriate authenticated navigation for %s', (role) => {
    renderAuth(role === 'ADMIN' ? '/admin' : '/events', { role })
    const navigation = nav()
    expect(navigation.getByRole('button', { name: /log out/i })).toBeVisible()
    expect(navigation.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument()
    if (role === 'ADMIN') {
      expect(navigation.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/admin')
      expect(navigation.queryByRole('link', { name: 'My Bookings' })).not.toBeInTheDocument()
      expect(navigation.queryByRole('link', { name: 'Explore Events' })).not.toBeInTheDocument()
    } else {
      expect(navigation.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
      expect(navigation.getByRole('link', { name: 'Explore Events' })).toBeVisible()
      expect(navigation.getByRole('link', { name: 'My Bookings' })).toBeVisible()
      expect(navigation.queryByRole('link', { name: 'Manage Events' })).not.toBeInTheDocument()
    }
  })
})

function ProtectedRequestProbe() {
  const { authenticatedRequest } = useAuth()
  return (
    <button type="button" onClick={() => void authenticatedRequest('/api/bookings/me').catch(() => {})}>
      Check protected API
    </button>
  )
}

it('redirects a signed-in user to login when a protected request expires their session', async () => {
  mockedRequest.mockResolvedValueOnce(loginResult)
  const { user } = renderAuth('/login', { probe: true, children: <ProtectedRequestProbe /> })
  await fill(user, credentials)
  await user.click(submit('Log in'))
  await waitFor(() => expect(path()).toHaveTextContent(/^\/dashboard$/))

  mockedRequest.mockRejectedValueOnce(new ApiError('Unauthorized', { kind: 'http', status: 401 }))
  await user.click(submit('Check protected API'))
  expect(mockedRequest).toHaveBeenLastCalledWith('/api/bookings/me', expect.objectContaining({ accessToken }))
  await waitFor(() => expect(path()).toHaveTextContent(/^\/login$/))
  expect(readSession()).toMatchObject({ user: null, accessToken: null })
})

it('logs out through shared navigation and redirects from the protected page', async () => {
  mockedRequest.mockResolvedValueOnce(loginResult)
  const { user } = renderAuth('/login', { probe: true })
  await fill(user, credentials)
  await user.click(submit('Log in'))
  await waitFor(() => expect(path()).toHaveTextContent(/^\/dashboard$/))

  const navigation = within(screen.getByRole('navigation', { name: 'Primary navigation' }))
  await user.click(navigation.getByRole('button', { name: /log out/i }))
  await waitFor(() => expect(path()).toHaveTextContent(/^\/login$/))
  expect(readSession()).toMatchObject({ user: null, accessToken: null })
})
