import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { request } from '../api/api-client'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { EventAvailability, EventFacts, eventLinkStyle } from './EventCard'
import type { TicketEvent } from './event-types'
import { useEventRequest } from './use-event-request'

export function EventDetailsPage() {
  const { id = '' } = useParams()
  const load = useCallback((signal: AbortSignal) =>
    request<TicketEvent>('/api/v1/events/' + encodeURIComponent(id), { signal }), [id])
  const { result, retry } = useEventRequest(load)

  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <Link to="/events" className={eventLinkStyle}>Back to events</Link>
      <div className="space-y-5 rounded-xl border border-divider bg-surface p-5 sm:p-8">
        <h1 className="text-3xl font-bold tracking-tight wrap-anywhere">
          {result.status === 'ready' ? result.data.name : 'Event details'}
        </h1>
        {result.status === 'loading' && <LoadingState message="Loading event details…" />}
        {result.status === 'error' && (result.notFound
          ? <EmptyState title="Event not found" description="This event may no longer be available." />
          : <ErrorState message="Could not load event details." retry={{ label: 'Try again', onClick: retry }} />)}
        {result.status === 'ready' && (
          <>
            <EventAvailability event={result.data} asOf={result.loadedAt} />
            {result.data.description?.trim() && <p className="whitespace-pre-wrap wrap-anywhere">{result.data.description}</p>}
            <EventFacts event={result.data} showCapacity />
          </>
        )}
      </div>
    </section>
  )
}
