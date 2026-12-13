import { Navigate, Outlet, useLocation } from 'react-router'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { useAuth } from './auth-context'

export function RequireAuth({ adminOnly = false }: { adminOnly?: boolean }) {
  const { user, isAuthenticated, restoreState, retryRestoration, explicitlyLoggedOut } = useAuth()
  const { pathname, search, hash } = useLocation()

  if (restoreState === 'checking') return <LoadingState message="Restoring your session…" />
  if (restoreState === 'unavailable' && retryRestoration) {
    return <ErrorState message="Could not verify your session. Please try again." retry={{ label: 'Retry', onClick: retryRestoration }} />
  }
  if (!isAuthenticated) {
    const state = explicitlyLoggedOut ? null : { from: pathname + search + hash }
    return <Navigate to={adminOnly ? '/admin/login' : '/login'} replace state={state} />
  }
  if (adminOnly && user?.role !== 'ADMIN') {
    return <Navigate to="/unauthorized" replace />
  }
  return <Outlet />
}
