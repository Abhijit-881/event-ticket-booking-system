import { useId, useRef, useState } from 'react'
import { Link, matchPath, NavLink, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { Button } from './Button'

const guestLinks = [
  { to: '/login', label: 'Log in', mark: '↗' },
  { to: '/register', label: 'Create account', mark: '+' },
]
const memberLinks = [
  { to: '/dashboard', label: 'Dashboard', mark: '◫' },
  { to: '/events', label: 'Explore Events', mark: '◇' },
  { to: '/bookings', label: 'My Bookings', mark: '▤' },
  { to: '/account', label: 'My Account', mark: '◉' },
]
const adminLinks = [
  { to: '/admin', label: 'Dashboard', mark: '◫' },
  { to: '/admin/events', label: 'Manage Events', mark: '▤' },
  { to: '/admin/events/new', label: 'Create Event', mark: '+' },
  { to: '/admin/seats', label: 'Manage Seats', mark: '▦' },
  { to: '/admin/account', label: 'My Account', mark: '◉' },
]

function NavigationLinks({ onNavigate }: { onNavigate: () => void }) {
  const { user, isAuthenticated, logout } = useAuth()
  const navigate = useNavigate()
  const admin = user?.role === 'ADMIN'
  const links = isAuthenticated ? (admin ? adminLinks : memberLinks) : guestLinks
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map((name) => Array.from(name)[0]).join('').toUpperCase()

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
          <span className="rail-avatar" aria-hidden="true">{initials}</span>
          <div className="min-w-0"><p className="rail-name">{user?.name}</p><p className="rail-role">{admin ? 'Administrator' : 'Customer'}</p></div>
          <button type="button" className="rail-logout" onClick={() => {
            onNavigate()
            logout()
            navigate(admin ? '/admin/login' : '/login', { replace: true, state: null })
          }}>Log out</button>
        </div>
      )}
    </>
  )
}

export function AppNavigation({ holographicLogin = false }: { holographicLogin?: boolean }) {
  const { user, isAuthenticated } = useAuth()
  const { pathname } = useLocation()
  const adminLogin = Boolean(matchPath('/admin/login', pathname))
  const admin = isAuthenticated && user?.role === 'ADMIN'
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
          to={admin ? '/admin' : adminLogin ? '/admin/login' : isAuthenticated ? '/dashboard' : '/events'}
          onClick={() => setMenuOpen(false)}
          className="rail-brand"
        >
          {holographicLogin ? <span>Eventora</span> : (
            <>
              <span aria-hidden="true" className="brand-mark">i</span>
              <span>Incubyte <strong>{admin || adminLogin ? 'Admin Portal' : 'Tickets'}</strong></span>
            </>
          )}
        </Link>
        {!adminLogin && <nav aria-label="Primary navigation" className="primary-nav">
          <NavigationLinks onNavigate={() => setMenuOpen(false)} />
        </nav>}
        {!adminLogin && <Button
          ref={toggle}
          type="button"
          className="rail-toggle"
          aria-controls={menuId}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? 'Close' : 'Menu'}
        </Button>}
      </div>
      {!adminLogin && <nav
        id={menuId}
        aria-label="Mobile navigation"
        hidden={!menuOpen}
        className="mobile-nav"
        onKeyDown={(event) => { if (event.key === 'Escape') closeMobileMenu() }}
      >
        <div className="grid gap-1">
          <NavigationLinks onNavigate={closeMobileMenu} />
        </div>
      </nav>}
    </>
  )
}
