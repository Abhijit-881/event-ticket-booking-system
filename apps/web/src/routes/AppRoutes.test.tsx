import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import { AuthContext, type AuthSession } from '../auth/auth-context'
import { AppRoutes } from './AppRoutes'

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
    async login() {},
    logout() {},
    async authenticatedRequest() { throw new Error('Unexpected API request') },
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
  it('redirects the root route to events', async () => {
    renderRoute('/')

    await waitFor(() => {
      expect(
        screen.getByRole('status', { name: 'Current route' }),
      ).toHaveTextContent(/^\/events$/)
    })
    expect(screen.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible()
  })

  it.each([
    ['/login', 'Log in'],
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

  it.each([
    ['/events/:id', 'Event details'],
    ['/admin/events/:id/edit', 'Edit event'],
  ])('renders the dynamic event ID for %s', (route, heading) => {
    for (const id of [
      'a98c2e9c-b85c-4b64-bd97-c08f435edcde',
      '853d6c63-b340-4405-b66e-a7a7daf06fe1',
    ]) {
      const { unmount } = renderRoute(route.replace(':id', id))

      expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible()
      expect(
        within(screen.getByRole('main')).getByText(id, { exact: false }),
      ).toBeVisible()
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
    expect(navigation.getByRole('link', { name: 'Events' })).toHaveAttribute(
      'href', '/events',
    )
    expect(navigation.getByRole('link', { name: 'My bookings' })).toHaveAttribute(
      'href', '/bookings',
    )
  })

  it('changes the page through the router without changing the document URL', async () => {
    const user = userEvent.setup()
    const documentUrl = window.location.href
    renderRoute('/events')
    const eventsHeading = screen.getByRole('heading', { level: 1, name: 'Events' })

    await user.click(primaryNavigation().getByRole('link', { name: 'My bookings' }))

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
      navigation.getByRole('link', { name: 'My bookings', current: 'page' }),
    ).toBeInTheDocument()
    expect(navigation.getByRole('link', { name: 'Events' })).not.toHaveAttribute(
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
    expect(within(menu).getByRole('link', { name: 'My bookings' })).toBeVisible()

    await user.click(mobileToggle())
    expect(mobileToggle()).toHaveAttribute('aria-expanded', 'false')
    expect(mobileNavigation()).not.toBeInTheDocument()
  })

  it('closes the mobile menu after following a link', async () => {
    const user = userEvent.setup()
    renderRoute('/events')

    await user.click(mobileToggle())
    const menu = screen.getByRole('navigation', { name: 'Mobile navigation' })
    await user.click(within(menu).getByRole('link', { name: 'My bookings' }))

    expect(screen.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible()
    expect(mobileToggle()).toHaveAttribute('aria-expanded', 'false')
    expect(mobileNavigation()).not.toBeInTheDocument()
  })
})
