import type { ReactNode } from 'react'
import { Link, matchPath, Navigate, Route, Routes, useLocation } from 'react-router'
import { AdminDashboard } from '../admin/AdminDashboard'
import { EventEditor } from '../admin/EventEditor'
import { AccountPage } from '../auth/AccountPage'
import { AuthPage } from '../auth/AuthPage'
import { RequireAuth } from '../auth/RequireAuth'
import { useAuth } from '../auth/auth-context'
import { MyBookingsPage } from '../bookings/MyBookingsPage'
import { AppNavigation } from '../components/AppNavigation'
import { EventsPage } from '../events/EventsPage'
import { EventDetailsPage } from '../events/EventDetailsPage'
import { AppLayout } from '../layouts/AppLayout'
import { CustomerDashboard } from '../events/CustomerDashboard'

function Page({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-divider bg-surface p-6 sm:p-8">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {children}
    </section>
  )
}

function NotFoundPage() {
  return (
    <Page title="Page not found">
      <Link
        to="/events"
        className="inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        Back to events
      </Link>
    </Page>
  )
}

export function AppRoutes() {
  const { pathname } = useLocation()
  const { user, isAuthenticated } = useAuth()
  const holographicLogin = Boolean(matchPath('/login', pathname) || matchPath('/admin/login', pathname))
  const portal = !isAuthenticated || holographicLogin
    ? 'public'
    : user?.role === 'ADMIN' ? 'admin' : 'customer'

  return (
    <AppLayout header={<AppNavigation holographicLogin={holographicLogin} />} portal={portal} holographicLogin={holographicLogin}>
      <Routes key={pathname}>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/admin/login" element={<AuthPage mode="admin" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/events/:id" element={<EventDetailsPage />} />
        <Route element={<RequireAuth />}>
          <Route path="/" element={<Navigate to={user?.role === 'ADMIN' ? '/admin' : '/dashboard'} replace />} />
          <Route path="/dashboard" element={<CustomerDashboard />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/bookings" element={<MyBookingsPage />} />
          <Route path="/account" element={<AccountPage />} />
        </Route>
        <Route element={<RequireAuth adminOnly />}>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/events" element={<AdminDashboard view="events" />} />
          <Route path="/admin/seats" element={<AdminDashboard view="seats" />} />
          <Route path="/admin/account" element={<AccountPage />} />
          <Route path="/admin/events/new" element={<EventEditor />} />
          <Route path="/admin/events/:id/edit" element={<EventEditor />} />
        </Route>
        <Route path="/unauthorized" element={<Page title="Access denied" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AppLayout>
  )
}
