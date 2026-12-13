import { useCallback } from 'react'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { formatUtcDateTime } from '../events/event-date'
import { useEventRequest } from '../events/use-event-request'
import { useAuth, type AuthUser } from './auth-context'

export function AccountPage() {
  const { authenticatedRequest } = useAuth()
  const load = useCallback((signal: AbortSignal) => authenticatedRequest<AuthUser>('/api/v1/auth/me', { signal }), [authenticatedRequest])
  const { result, retry } = useEventRequest(load)

  return (
    <section className="space-y-6">
      <div className="page-heading">
        <h1>My Account</h1>
        <p>Review your profile and access level.</p>
      </div>
      {result.status === 'loading' && <LoadingState message="Loading your account…" />}
      {(result.status === 'error' || result.status === 'cancelled') && (
        <ErrorState message="Could not load your account." retry={{ label: 'Try again', onClick: retry }} />
      )}
      {result.status === 'ready' && (
        <section aria-label="Account profile" className="premium-panel max-w-3xl">
          <div className="flex items-center gap-4 border-b border-divider pb-5">
            <span aria-hidden="true" className="profile-avatar">{result.data.name.trim().charAt(0).toUpperCase()}</span>
            <div className="min-w-0">
              <h2 className="text-xl font-bold wrap-anywhere">{result.data.name}</h2>
              <p className="text-sm text-secondary">{result.data.role === 'ADMIN' ? 'Administrator' : 'Customer'}</p>
            </div>
          </div>
          <dl className="mt-5 grid gap-5 sm:grid-cols-2">
            <div className="min-w-0"><dt className="text-sm text-secondary">Email address</dt><dd className="mt-1 font-medium wrap-anywhere">{result.data.email}</dd></div>
            <div><dt className="text-sm text-secondary">Account created</dt><dd className="mt-1 font-medium"><time dateTime={result.data.createdAt}>{formatUtcDateTime(result.data.createdAt)}</time></dd></div>
          </dl>
        </section>
      )}
    </section>
  )
}
