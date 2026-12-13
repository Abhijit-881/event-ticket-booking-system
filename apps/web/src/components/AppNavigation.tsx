import { useId, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { Button } from './Button'

const guestLinks = [
  { to: '/login', label: 'Log in', mark: '↗' },
  { to: '/register', label: 'Create account', mark: '+' },
]
const memberLinks = [
  { to: '/dashboard', label: 'Dashboard', mark: '◫' },
  { to: '/events', label: 'Events', mark: '◇' },
  { to: '/bookings', label: 'My bookings', mark: '▤' },
  { to: '/account', label: 'My Account', mark: '◉' },
]
const adminLinks = [
  { to: '/admin', label: 'Admin', mark: '◫' },
  { to: '/admin/events', label: 'Manage Events', mark: '▤' },
  { to: '/admin/seats', label: 'Manage Seats', mark: '▦' },
  ...memberLinks.filter(({ to }) => to !== '/dashboard'),
]

function NavigationLinks({ onNavigate }: { onNavigate: () => void }) {
  const { user, isAuthenticated, logout } = useAuth()
  const links = isAuthenticated ? (user?.role === 'ADMIN' ? adminLinks : memberLinks) : guestLinks

  return (
    <>
      {links.map(({ to, label, mark }) => (
        <NavLink
          key={to}
          to={to}
          end
          onClick={onNavigate}
          className="rail-link"
        >
          <span aria-hidden="true" className="rail-mark">{mark}</span>
          {label}
        </NavLink>
      ))}
      {isAuthenticated && (
        <div className="rail-session">
          <span className="rail-avatar" aria-hidden="true">{user?.name.trim().charAt(0).toUpperCase()}</span>
          <div className="min-w-0"><p className="rail-name">{user?.name}</p><p className="rail-role">{user?.role === 'ADMIN' ? 'Administrator' : 'Customer'}</p></div>
          <button type="button" className="rail-logout" onClick={() => {
            onNavigate()
            logout()
          }}>Log out</button>
        </div>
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
      <div className="rail-inner">
        <Link
          to="/events"
          onClick={() => setMenuOpen(false)}
          className="rail-brand"
        >
          <span aria-hidden="true" className="brand-mark">i</span>
          <span>Incubyte <strong>Tickets</strong></span>
        </Link>
        <nav aria-label="Primary navigation" className="primary-nav">
          <NavigationLinks onNavigate={() => setMenuOpen(false)} />
        </nav>
        <Button
          ref={toggle}
          type="button"
          className="rail-toggle"
          aria-controls={menuId}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? 'Close' : 'Menu'}
        </Button>
      </div>
      <nav
        id={menuId}
        aria-label="Mobile navigation"
        hidden={!menuOpen}
        className="mobile-nav"
        onKeyDown={(event) => { if (event.key === 'Escape') closeMobileMenu() }}
      >
        <div className="grid gap-1">
          <NavigationLinks onNavigate={closeMobileMenu} />
        </div>
      </nav>
    </>
  )
}
