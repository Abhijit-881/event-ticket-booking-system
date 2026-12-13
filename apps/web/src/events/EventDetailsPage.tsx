import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { request } from '../api/api-client'
import { useAuth } from '../auth/auth-context'
import { BookingSection } from '../bookings/BookingSection'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { EventAvailability, EventFacts, eventLinkStyle } from './EventCard'
import { EventArtwork } from './EventArtwork'
import type { TicketEvent } from './event-types'
import { useEventRequest } from './use-event-request'
import { useEventStart } from './use-event-start'

export function EventDetailsPage() {
  const { id = '' } = useParams()
  const { isAuthenticated } = useAuth()
  const load = useCallback((signal: AbortSignal) =>
    request<TicketEvent>('/api/v1/events/' + encodeURIComponent(id), { signal }), [id])
  const { result, lastReady, retry } = useEventRequest(load)
  const snapshot = result.status === 'ready' ? result : lastReady
  const event = snapshot?.data
  const { started, markStarted } = useEventStart(event?.eventDate)
  const availabilityTime = started && event ? Date.parse(event.eventDate) : snapshot?.loadedAt ?? 0

  return (
    <section className="space-y-5">
      <Link to="/events" className={eventLinkStyle}>Back to events</Link>
      <div className="premium-panel detail-panel">
        {event && <EventArtwork category={event.category} />}
        <div className="detail-content">
          <h1 className="text-3xl font-bold tracking-tight wrap-anywhere">{event?.name ?? 'Event details'}</h1>
          {!event && result.status === 'loading' && <LoadingState message="Loading event details…" />}
          {!event && result.status === 'error' && (result.notFound
            ? <EmptyState title="Event not found" description="This event may no longer be available." />
            : <ErrorState message="Could not load event details." retry={{ label: 'Try again', onClick: retry }} />)}
          {event && (
            <div className="detail-grid">
              <div className="space-y-5">
                <EventAvailability event={event} asOf={availabilityTime} />
                {event.description?.trim() && <p className="whitespace-pre-wrap wrap-anywhere">{event.description}</p>}
                <EventFacts event={event} showCapacity showTicketInfo={!isAuthenticated} />
              </div>
              <BookingSection event={event} inventory={result.status} refreshInventory={retry}
                started={Date.parse(event.eventDate) <= availabilityTime} onStarted={markStarted} />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
