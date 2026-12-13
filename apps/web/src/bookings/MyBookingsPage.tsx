import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/api-client'
import { useAuth, type AuthUser } from '../auth/auth-context'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { eventLinkStyle } from '../events/EventCard'
import { useEventRequest } from '../events/use-event-request'
import { BookingCard } from './BookingCard'
import { CancelBookingDialog } from './CancelBookingDialog'
import type { Booking, HistoryBooking } from './booking-types'

type Selection = { id: string; trigger: HTMLButtonElement }

const uncertain = 'Could not confirm cancellation. Refresh booking history before trying again.'

function BookingDashboard({ user }: { user: AuthUser }) {
  const { authenticatedRequest } = useAuth()
  const heading = useRef<HTMLHeadingElement>(null)
  const operation = useRef<AbortController | null>(null)
  const [selection, setSelection] = useState<Selection>()
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<string>()
  const [success, setSuccess] = useState<string>()
  const [cancelled, setCancelled] = useState<Record<string, Booking>>({})
  const [needsVerification, setNeedsVerification] = useState<Record<string, HistoryBooking[]>>({})
  const load = useCallback((signal: AbortSignal) =>
    authenticatedRequest<HistoryBooking[]>('/api/bookings/me', { signal }), [authenticatedRequest])
  const { result, lastReady, retry } = useEventRequest(load)
  const snapshot = result.status === 'ready' ? result : lastReady
  const bookings = snapshot?.data.map((booking) => cancelled[booking.id]
    ? { ...booking, ...cancelled[booking.id] } : booking) ?? []
  const selected = bookings.find((booking) => booking.id === selection?.id)

  useEffect(() => () => operation.current?.abort(), [])

  async function confirmCancellation() {
    if (operation.current || !selected || result.status !== 'ready' ||
      selected.status !== 'CONFIRMED' || needsVerification[selected.id] === result.data) return

    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    setFeedback(undefined)
    setSuccess(undefined)
    const previousHistory = result.data
    const id = selected.id
    try {
      const updated = await authenticatedRequest<Booking>('/api/bookings/' + encodeURIComponent(id) + '/cancel', {
        method: 'POST', signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (updated?.id !== id || updated.status !== 'CANCELLED') throw new Error('Unexpected cancellation response')
      setCancelled((previous) => ({ ...previous, [id]: updated }))
      setSuccess('Booking cancelled.')
    } catch (error) {
      if (controller.signal.aborted) return
      const status = error instanceof ApiError ? error.status : undefined
      switch (status) {
        case 401: setFeedback('Your session expired. Sign in to continue.'); break
        case 403: setFeedback('You do not have permission to cancel this booking.'); break
        case 404:
          setNeedsVerification((previous) => ({ ...previous, [id]: previousHistory }))
          setFeedback('Booking not found or no longer available.')
          break
        case 409:
          setNeedsVerification((previous) => ({ ...previous, [id]: previousHistory }))
          setFeedback('Booking availability changed. It may already be cancelled or the event may have started.')
          retry()
          break
        case 429: setFeedback('Too many requests. Please try again later.'); break
        default:
          setNeedsVerification((previous) => ({ ...previous, [id]: previousHistory }))
          setFeedback(uncertain)
      }
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null
        setPending(false)
        setSelection(undefined)
      }
    }
  }

  return (
    <section className="space-y-6">
      <div className="page-heading">
        <h1 ref={heading} tabIndex={-1}>My bookings</h1>
        <p>Review your tickets and manage eligible bookings.</p>
      </div>
      <section aria-labelledby="booking-account-heading" className="premium-panel space-y-3">
        <h2 id="booking-account-heading" className="text-lg font-bold">Account information</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-secondary">Name</dt><dd className="font-medium wrap-anywhere">{user.name}</dd></div>
          <div><dt className="text-secondary">Email</dt><dd className="font-medium wrap-anywhere">{user.email}</dd></div>
          <div><dt className="text-secondary">Role</dt><dd className="font-medium">{user.role}</dd></div>
        </dl>
      </section>
      <section aria-labelledby="booking-history-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="booking-history-heading" className="text-xl font-bold">Booking history</h2>
          {snapshot && <Button type="button" disabled={pending || result.status === 'loading'} onClick={retry}>Refresh history</Button>}
        </div>
        {success && <p role="status" className="rounded-lg bg-success/10 p-3 text-sm font-medium">{success}</p>}
        {feedback && <ErrorState message={feedback} />}
        {result.status === 'loading' && <LoadingState message="Loading bookings…" />}
        {result.status === 'error' && (
          <ErrorState message={snapshot ? 'Could not refresh bookings.' : 'Could not load bookings.'}
            retry={snapshot ? undefined : { label: 'Try again', onClick: retry }} />
        )}
        {result.status === 'cancelled' && !snapshot && (
          <Button type="button" onClick={retry}>Refresh history</Button>
        )}
        {bookings.length === 0 && result.status === 'ready' && (
          <div className="text-center">
            <EmptyState title="No bookings yet" description="Your ticket bookings will appear here." />
            <Link className={eventLinkStyle} to="/events">Discover events</Link>
          </div>
        )}
        <div className="management-grid">
          {bookings.map((booking) => (
            <BookingCard key={booking.id} booking={booking} loadedAt={snapshot?.loadedAt ?? 0}
              cancellationDisabled={pending || result.status !== 'ready' || needsVerification[booking.id] === snapshot?.data}
              onCancel={(event) => setSelection({ id: booking.id, trigger: event.currentTarget })} />
          ))}
        </div>
      </section>
      {selection && selected && (
        <CancelBookingDialog booking={selected} trigger={selection.trigger} fallbackFocus={heading}
          pending={pending} onDismiss={() => setSelection(undefined)} onConfirm={confirmCancellation}
          onEventStarted={() => {
            setFeedback('This event has already started. Cancellation is closed.')
            setSelection(undefined)
          }} />
      )}
    </section>
  )
}

export function MyBookingsPage() {
  const { user, accessToken, sessionVersion } = useAuth()
  return user ? <BookingDashboard key={sessionVersion ?? accessToken} user={user} /> : null
}
