import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from './auth-context'

export function RequireAuth({ adminOnly = false }: { adminOnly?: boolean }) {
  const { user, isAuthenticated } = useAuth()
  const { pathname, search, hash } = useLocation()

  if (!isAuthenticated) {
    return <Navigate to={adminOnly ? '/admin/login' : '/login'} replace state={{ from: pathname + search + hash }} />
  }
  if (adminOnly && user?.role !== 'ADMIN') {
    return <Navigate to="/unauthorized" replace />
  }
  return <Outlet />
}
