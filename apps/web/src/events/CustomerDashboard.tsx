import { useCallback } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/auth-context'
import type { HistoryBooking } from '../bookings/booking-types'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { EventCard } from './EventCard'
import type { EventPageResult } from './event-types'
import { useEventRequest } from './use-event-request'

export function CustomerDashboard() {
  const { authenticatedRequest, user } = useAuth()
  const load = useCallback(async (signal: AbortSignal) => {
    const [events, bookings] = await Promise.all([
      authenticatedRequest<EventPageResult>('/api/events', { signal, query: { page: 1, limit: 3 } }),
      authenticatedRequest<HistoryBooking[]>('/api/bookings/me', { signal }),
    ])
    return { events, bookings }
  }, [authenticatedRequest])
  const { result, retry } = useEventRequest(load)

  return (
    <section className="space-y-7">
      <div className="workspace-hero">
        <div>
          <h1>Customer dashboard</h1>
          <p className="wrap-anywhere">Welcome, {user?.name}. Find upcoming events and keep track of your tickets.</p>
          <Link className="hero-action" to="/events">Explore events <span aria-hidden="true">↗</span></Link>
        </div>
      </div>
      {result.status === 'loading' && <LoadingState message="Loading your dashboard…" />}
      {(result.status === 'error' || result.status === 'cancelled') && (
        <ErrorState message="Could not load your dashboard." retry={{ label: 'Try again', onClick: retry }} />
      )}
      {result.status === 'ready' && (
        <>
          <section aria-label="Your activity">
            <dl className="metric-grid">
              <div className="metric-card"><dt>Upcoming events</dt><dd>{result.data.events.meta.total}</dd></div>
              <div className="metric-card"><dt>Bookings</dt><dd>{result.data.bookings.length}</dd></div>
              <div className="metric-card"><dt>Confirmed tickets</dt><dd>{result.data.bookings.reduce((sum, item) => item.status === 'CONFIRMED' ? sum + item.quantity : sum, 0)}</dd></div>
            </dl>
          </section>
          <section aria-labelledby="upcoming-heading" className="space-y-4">
            <div className="section-heading">
              <h2 id="upcoming-heading">Upcoming events</h2>
              <Link className="secondary-action" to="/bookings">My bookings</Link>
            </div>
            {result.data.events.data.length ? (
              <div className="event-grid dashboard-events">
                {result.data.events.data.map(event => <EventCard key={event.id} event={event} asOf={result.loadedAt} />)}
              </div>
            ) : <EmptyState title="No upcoming events" description="Check back for new events." />}
          </section>
        </>
      )}
    </section>
  )
}
