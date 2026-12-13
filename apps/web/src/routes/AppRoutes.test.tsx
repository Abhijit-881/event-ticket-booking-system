import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthSession } from '../auth/auth-context'
import { request } from '../api/api-client'
import { emptyEventPage, eventFixture } from '../events/event-test-fixtures'
import { AppRoutes } from './AppRoutes'

vi.mock('../api/api-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/api-client')>(),
  request: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(request).mockReset()
  vi.mocked(request).mockImplementation(async (path) => {
    const prefix = '/api/v1/events/'
    if (path.startsWith(prefix)) return eventFixture(path.slice(prefix.length)) as never
    throw new Error('Unexpected public API request')
  })
})

function LocationProbe() {
  const { pathname } = useLocation()
  return <output aria-label="Current route">{pathname}</output>
}

function renderRoute(path: string) {
  const session: AuthSession = {
    user: {
      id: '4501cf58-2e68-4031-a606-0a5b0d1c3363',
      name: 'Routing test user',
      email: 'routing@example.invalid',
      role: path.startsWith('/admin') ? 'ADMIN' : 'USER',
      createdAt: '2030-04-01T12:00:00.000Z',
    },
    accessToken: 'synthetic-routing-token',
    async login() { throw new Error('Already signed in for this route test') },
    logout() {},
    async authenticatedRequest<T>(path: string) {
      if (path === '/api/bookings/me') return [] as T
      if (path !== '/api/events') throw new Error('Unexpected protected API request')
      return emptyEventPage as T
    },
  }
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={session}>
        <AppRoutes />
      </AuthContext.Provider>
      <LocationProbe />
    </MemoryRouter>,
  )
}

describe('Application routes', () => {
  it('redirects a signed-in customer from the root route to their dashboard', async () => {
    renderRoute('/')

    await waitFor(() => {
      expect(
        screen.getByRole('status', { name: 'Current route' }),
      ).toHaveTextContent(/^\/dashboard$/)
    })
    expect(screen.getByRole('heading', { level: 1, name: 'Customer dashboard' })).toBeVisible()
  })

  it.each([
    ['/login', 'Customer Login'],
    ['/register', 'Create account'],
    ['/events', 'Events'],
    ['/bookings', 'My bookings'],
    ['/admin', 'Admin dashboard'],
    ['/admin/events/new', 'Create event'],
    ['/unauthorized', 'Access denied'],
    ['/unknown-page', 'Page not found'],
  ])('renders %s with the page heading %s', (path, heading) => {
    renderRoute(path)

    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  })

  it.each(['/events/:id', '/admin/events/:id/edit'])('renders the dynamic event ID for %s', async (route) => {
    for (const id of [
      'a98c2e9c-b85c-4b64-bd97-c08f435edcde',
      '853d6c63-b340-4405-b66e-a7a7daf06fe1',
    ]) {
      const { unmount } = renderRoute(route.replace(':id', id))
      const main = within(screen.getByRole('main'))
      if (route === '/events/:id') {
        expect(await main.findByRole('heading', { level: 1, name: eventFixture(id).name })).toBeVisible()
        expect(request).toHaveBeenLastCalledWith('/api/v1/events/' + id, expect.any(Object))
      } else {
        expect(main.getByRole('heading', { level: 1, name: 'Edit event' })).toBeVisible()
        expect(await main.findByLabelText('Event name')).toHaveDisplayValue(eventFixture(id).name)
        expect(request).toHaveBeenLastCalledWith('/api/v1/events/' + id, expect.any(Object))
      }
      unmount()
    }
  })

  it('renders page content in main and shared navigation in a separate banner', () => {
    renderRoute('/events')

    const main = screen.getByRole('main')
    const banner = screen.getByRole('banner')
    expect(within(main).getByRole('heading', { level: 1, name: 'Events' })).toBeVisible()
    expect(
      within(banner).getByRole('navigation', { name: 'Primary navigation' }),
    ).toBeInTheDocument()
    expect(main).not.toContainElement(banner)
  })
})

describe('Shared navigation', () => {
  function primaryNavigation() {
    return within(screen.getByRole('navigation', { name: 'Primary navigation' }))
  }

  function mobileToggle() {
    return screen.getByRole('button', { name: /navigation menu/i })
  }

  function mobileNavigation() {
    return screen.queryByRole('navigation', { name: 'Mobile navigation' })
  }

  it('offers accessible links to events and bookings', () => {
    renderRoute('/events')

    const navigation = primaryNavigation()
    expect(navigation.getByRole('link', { name: 'Explore Events' })).toHaveAttribute(
      'href', '/events',
    )
    expect(navigation.getByRole('link', { name: 'My Bookings' })).toHaveAttribute(
      'href', '/bookings',
    )
  })

  it('changes the page through the router without changing the document URL', async () => {
    const user = userEvent.setup()
    const documentUrl = window.location.href
    renderRoute('/events')
    const eventsHeading = screen.getByRole('heading', { level: 1, name: 'Events' })

    await user.click(primaryNavigation().getByRole('link', { name: 'My Bookings' }))

    expect(screen.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible()
    expect(eventsHeading).not.toBeInTheDocument()
    expect(
      screen.getByRole('status', { name: 'Current route' }),
    ).toHaveTextContent(/^\/bookings$/)
    expect(window.location.href).toBe(documentUrl)
  })

  it('marks the current page in shared navigation', () => {
    renderRoute('/bookings')

    const navigation = primaryNavigation()
    expect(
      navigation.getByRole('link', { name: 'My Bookings', current: 'page' }),
    ).toBeInTheDocument()
    expect(navigation.getByRole('link', { name: 'Explore Events' })).not.toHaveAttribute(
      'aria-current', 'page',
    )
  })

  it('exposes a named mobile navigation toggle with a collapsed state', () => {
    renderRoute('/events')

    expect(mobileToggle()).toHaveAttribute('aria-expanded', 'false')
    expect(mobileNavigation()).not.toBeInTheDocument()
  })

  it('opens and closes the mobile menu using its toggle', async () => {
    const user = userEvent.setup()
    renderRoute('/events')

    await user.click(mobileToggle())
    expect(mobileToggle()).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('navigation', { name: 'Mobile navigation' })
    expect(within(menu).getByRole('link', { name: 'My Bookings' })).toBeVisible()

    await user.click(mobileToggle())
    expect(mobileToggle()).toHaveAttribute('aria-expanded', 'false')
    expect(mobileNavigation()).not.toBeInTheDocument()
  })

  it('closes the mobile menu after following a link', async () => {
    const user = userEvent.setup()
    renderRoute('/events')

    await user.click(mobileToggle())
    const menu = screen.getByRole('navigation', { name: 'Mobile navigation' })
    await user.click(within(menu).getByRole('link', { name: 'My Bookings' }))

    expect(screen.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible()
    expect(mobileToggle()).toHaveAttribute('aria-expanded', 'false')
    expect(mobileNavigation()).not.toBeInTheDocument()
  })
})
