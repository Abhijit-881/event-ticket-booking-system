import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accessToken, credentials, mockedRequest, profile, renderAuth } from '../auth/auth-test-helpers'
import { eventFixture } from '../events/event-test-fixtures'

vi.mock('../api/api-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/api-client')>(),
  request: vi.fn(),
}))

const event = { ...eventFixture('a98c2e9c-b85c-4b64-bd97-c08f435edcde'), name: 'Evening Concert' }
const page = { data: [event], meta: { page: 1, limit: 20, total: 23, totalPages: 2 } }
const history = [{ id: 'booking-fixture', status: 'CONFIRMED', quantity: 2, eventId: event.id, event }]
const account = { ...profile, name: 'Verified Account' }

function arrange(role: 'USER' | 'ADMIN' = 'USER') {
  mockedRequest.mockImplementation(async (path) => {
    switch (path) {
      case '/api/auth/login': return { ...profile, role, accessToken } as never
      case '/api/events': return page as never
      case '/api/bookings/me': return history as never
      case '/api/v1/auth/me': return { ...account, role } as never
      default: throw new Error('Unexpected API request')
    }
  })
}

async function signIn(from?: string) {
  const { user } = renderAuth('/login', { from })
  await user.type(screen.getByLabelText('Email'), credentials.email)
  await user.type(screen.getByLabelText('Password'), credentials.password)
  await user.click(screen.getByRole('button', { name: 'Log in' }))
  return user
}

const main = () => within(screen.getByRole('main'))
const navigation = () => within(screen.getByRole('navigation', { name: 'Primary navigation' }))

beforeEach(() => {
  mockedRequest.mockReset()
  arrange()
})

describe('premium workspace routes', () => {
  it('shows the customer dashboard and account links without administrative links', async () => {
    await signIn()
    expect(await main().findByRole('heading', { name: 'Customer dashboard' })).toBeVisible()
    expect(navigation().getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    expect(navigation().getByRole('link', { name: 'My Account' })).toHaveAttribute('href', '/account')
    expect(navigation().queryByRole('link', { name: 'Manage Events' })).toBeNull()
    expect(navigation().queryByRole('link', { name: 'Manage Seats' })).toBeNull()
  })

  it('uses the verified account endpoint and preserves the return path when signing in', async () => {
    await signIn('/account')
    expect(await main().findByRole('heading', { name: 'My Account' })).toBeVisible()
    expect(await main().findByText('Verified Account')).toBeVisible()
    expect(main().getByText(profile.email)).toBeVisible()
    expect(mockedRequest).toHaveBeenCalledWith('/api/v1/auth/me', expect.objectContaining({ accessToken }))
  })

  it('derives dashboard metrics from upcoming event metadata and the actual booking history', async () => {
    await signIn('/dashboard')
    expect(await main().findByRole('heading', { name: 'Customer dashboard' })).toBeVisible()
    const stats = within(await main().findByRole('region', { name: 'Your activity' }))
    expect(stats.getByText('23')).toBeVisible()
    expect(stats.getByText('2')).toBeVisible()
    expect(main().getByRole('link', { name: 'Explore events' })).toHaveAttribute('href', '/events')
    expect(mockedRequest).toHaveBeenCalledWith('/api/bookings/me', expect.objectContaining({ accessToken }))
  })

  it('redirects an administrator signing in without a return path to the admin dashboard', async () => {
    arrange('ADMIN')
    await signIn()
    expect(await main().findByRole('heading', { name: 'Admin dashboard' })).toBeVisible()
    expect(navigation().getByRole('link', { name: 'Manage Events' })).toHaveAttribute('href', '/admin/events')
    expect(navigation().getByRole('link', { name: 'Manage Seats' })).toHaveAttribute('href', '/admin/seats')
  })

  it.each(['/admin/events', '/admin/seats'])('denies a customer access to %s', async (path) => {
    renderAuth(path, { role: 'USER' })
    expect(await main().findByRole('heading', { name: 'Access denied' })).toBeVisible()
    expect(mockedRequest).not.toHaveBeenCalled()
  })

  it('provides a focused inventory view with existing seat actions', async () => {
    arrange('ADMIN')
    await signIn('/admin/seats')
    expect(await main().findByRole('heading', { name: 'Manage Seats' })).toBeVisible()
    expect(await main().findByRole('button', { name: 'Add seats' })).toBeVisible()
    expect(main().queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  it('keeps the event card readable with a fallback when artwork cannot load', async () => {
    await signIn()
    const card = await main().findByRole('article', { name: event.name })
    const image = card.querySelector('img')
    expect(image).not.toBeNull()
    fireEvent.error(image!)
    await waitFor(() => expect(card.querySelector('img')).toHaveAttribute('src', '/art/event-fallback.jpg'))
    fireEvent.error(card.querySelector('img')!)
    await waitFor(() => expect(card.querySelector('img')).toBeNull())
    expect(within(card).getByRole('link', { name: 'View details for Evening Concert' })).toBeVisible()
  })
})
