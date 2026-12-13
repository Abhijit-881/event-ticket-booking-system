import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { emptyEventPage } from '../events/event-test-fixtures'
import { accessToken, credentials, mockedRequest, profile, readSession, renderAuth } from './auth-test-helpers'

vi.mock('../api/api-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/api-client')>(),
  request: vi.fn(),
}))

const main = () => within(screen.getByRole('main'))
const nav = () => within(screen.getByRole('navigation', { name: 'Primary navigation' }))
const path = () => screen.getByLabelText('Current path').textContent

function signIn(route: string, role: 'USER' | 'ADMIN', from?: string) {
  mockedRequest.mockResolvedValueOnce({ ...profile, role, accessToken })
  return renderAuth(route, { from, probe: true }).user
}

async function submit(user: ReturnType<typeof signIn>) {
  await user.type(main().getByLabelText('Email'), credentials.email)
  await user.type(main().getByLabelText('Password'), credentials.password)
  await user.click(main().getByRole('button', { name: 'Log in' }))
}

beforeEach(() => {
  mockedRequest.mockReset()
  mockedRequest.mockImplementation(async (endpoint) => {
    if (endpoint === '/api/events') return emptyEventPage as never
    if (endpoint === '/api/bookings/me') return [] as never
    throw new Error('Unexpected API request')
  })
})

it('provides distinct customer and admin sign-in pages with clear cross-links', async () => {
  const { user } = renderAuth('/login')
  expect(main().getByRole('heading', { name: 'Customer Login' })).toBeVisible()
  await user.click(main().getByRole('link', { name: 'Administrator? Admin Login' }))
  expect(main().getByRole('heading', { name: 'Admin Login' })).toBeVisible()
  expect(main().queryByRole('link', { name: 'Create account' })).toBeNull()
  await user.click(main().getByRole('link', { name: 'Back to Customer Login' }))
  expect(path()).toBe('/login')
})

it('signs a customer into their dashboard with customer navigation and initials, then logs out', async () => {
  const user = signIn('/login', 'USER')
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Customer dashboard' })).toBeVisible()
  expect(nav().getAllByRole('link')).toHaveLength(4)
  for (const name of ['Dashboard', 'Explore Events', 'My Bookings', 'My Account']) {
    expect(nav().getByRole('link', { name })).toBeVisible()
  }
  expect(nav().getByText(profile.name)).toBeVisible()
  expect(nav().getByText('ER')).toBeVisible()
  expect(nav().getByText('Customer')).toBeVisible()
  await user.click(nav().getByRole('button', { name: 'Log out' }))
  expect(await main().findByRole('heading', { name: 'Customer Login' })).toBeVisible()
  expect(readSession()).toMatchObject({ user: null, accessToken: null })
})

it('signs an administrator into the admin workspace, with no customer links, then logs out', async () => {
  const user = signIn('/admin/login', 'ADMIN')
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Admin dashboard' })).toBeVisible()
  expect(within(screen.getByRole('banner')).getByRole('link', { name: 'TicketFlow Admin Portal' })).toHaveAttribute('href', '/admin')
  const links = nav().getAllByRole('link')
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/admin', '/admin/events', '/admin/events/new', '/admin/seats', '/admin/account'])
  expect(nav().getByRole('link', { name: 'Dashboard', current: 'page' })).toBeVisible()
  await user.click(nav().getByRole('button', { name: 'Log out' }))
  expect(await main().findByRole('heading', { name: 'Admin Login' })).toBeVisible()
  expect(readSession()).toMatchObject({ user: null, accessToken: null })
})

it('does not establish any frontend session when a USER tries the admin login', async () => {
  const user = signIn('/admin/login', 'USER')
  await submit(user)
  expect(await main().findByRole('alert')).toHaveTextContent('Invalid administrator credentials.')
  expect(path()).toBe('/admin/login')
  expect(readSession()).toMatchObject({ user: null, accessToken: null })
  expect(mockedRequest).toHaveBeenCalledExactlyOnceWith('/api/auth/login', expect.objectContaining({ body: credentials }))
})

it('sends administrators using Customer Login into the admin portal even with a customer return path', async () => {
  const user = signIn('/login', 'ADMIN', '/bookings')
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Admin dashboard' })).toBeVisible()
  expect(mockedRequest).not.toHaveBeenCalledWith('/api/bookings/me', expect.anything())
})

it('sends anonymous admin deep links to Admin Login and preserves an authorized return destination', async () => {
  const user = signIn('/admin/seats', 'ADMIN')
  expect(await main().findByRole('heading', { name: 'Admin Login' })).toBeVisible()
  await submit(user)
  expect(await main().findByRole('heading', { name: 'Manage Seats' })).toBeVisible()
  expect(path()).toBe('/admin/seats')
})

it('guards the administrator account deep link against a signed-in customer', async () => {
  renderAuth('/admin/account', { role: 'USER' })
  expect(await main().findByRole('heading', { name: 'Access denied' })).toBeVisible()
  expect(mockedRequest).not.toHaveBeenCalled()
})

it('shows only administrator destinations in the mobile menu and closes it after navigation', async () => {
  renderAuth('/admin', { role: 'ADMIN' })
  const user = userEvent.setup()
  const toggle = screen.getByRole('button', { name: /navigation menu/i })
  await user.click(toggle)
  const mobile = within(screen.getByRole('navigation', { name: 'Mobile navigation' }))
  expect(mobile.queryByRole('link', { name: /bookings|explore/i })).toBeNull()
  await user.click(mobile.getByRole('link', { name: 'Manage Seats' }))
  expect(await main().findByRole('heading', { name: 'Manage Seats' })).toBeVisible()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
})
