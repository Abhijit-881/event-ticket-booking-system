import { useId, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { Button } from './Button'

const guestLinks = [
  { to: '/login', label: 'Log in' },
  { to: '/register', label: 'Create account' },
]
const memberLinks = [
  { to: '/events', label: 'Events' },
  { to: '/bookings', label: 'My bookings' },
]
const adminLinks = [...memberLinks, { to: '/admin', label: 'Admin' }]

function NavigationLinks({ onNavigate }: { onNavigate: () => void }) {
  const { user, isAuthenticated, logout } = useAuth()
  const links = isAuthenticated ? (user?.role === 'ADMIN' ? adminLinks : memberLinks) : guestLinks

  return (
    <>
      {links.map(({ to, label }) => (
        <NavLink
          key={to}
          to={to}
          end
          onClick={onNavigate}
          className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary"
        >
          {label}
        </NavLink>
      ))}
      {isAuthenticated && (
        <Button type="button" onClick={() => {
          onNavigate()
          logout()
        }}>
          Log out
        </Button>
      )}
    </>
  )
}

export function AppNavigation() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const toggle = useRef<HTMLButtonElement>(null)

  function closeMobileMenu() {
    toggle.current?.focus()
    setMenuOpen(false)
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/events"
          onClick={() => setMenuOpen(false)}
          className="rounded-sm text-lg font-bold tracking-tight text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
        >
          Incubyte Tickets
        </Link>
        <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
          <NavigationLinks onNavigate={() => setMenuOpen(false)} />
        </nav>
        <Button
          ref={toggle}
          type="button"
          className="md:hidden"
          aria-controls={menuId}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        </Button>
      </div>
      <nav
        id={menuId}
        aria-label="Mobile navigation"
        hidden={!menuOpen}
        className="mt-3 border-t border-divider pt-3 md:hidden"
      >
        <div className="grid gap-1">
          <NavigationLinks onNavigate={closeMobileMenu} />
        </div>
      </nav>
    </>
  )
}
