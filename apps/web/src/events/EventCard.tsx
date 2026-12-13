import { useId } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '../components/StatusBadge'
import { formatCardDateTime, formatUtcDateTime } from './event-date'
import { displayEventPrice } from './event-price'
import { EventArtwork } from './EventArtwork'
import type { TicketEvent } from './event-types'
import { useEventStart } from './use-event-start'

export function EventAvailability({ event, asOf }: { event: TicketEvent; asOf: number }) {
  const started = Date.parse(event.eventDate) <= asOf
  return (
    <div className="flex flex-wrap gap-2">
      {started && <span className="rounded-full bg-warning/10 px-2.5 py-1 text-xs font-medium">Past event</span>}
      {event.availableSeats === 0 && <StatusBadge status="sold-out" />}
      {!started && event.availableSeats > 0 && <StatusBadge status="available" />}
    </div>
  )
}

export function EventFacts({ event, showCapacity = false, showTicketInfo = true }: { event: TicketEvent; showCapacity?: boolean; showTicketInfo?: boolean }) {
  return (
    <dl className="grid grid-cols-2 gap-4 text-sm">
      <div>
        <dt className="text-secondary">Category</dt>
        <dd className="font-medium wrap-anywhere">{event.category}</dd>
      </div>
      <div>
        <dt className="text-secondary">Venue</dt>
        <dd className="font-medium wrap-anywhere">{event.venue}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-secondary">Date and time</dt>
        <dd className="font-medium"><time dateTime={event.eventDate}>{formatUtcDateTime(event.eventDate)}</time></dd>
      </div>
      {showTicketInfo && (
        <>
          <div>
            <dt className="text-secondary">Ticket price</dt>
            <dd className="font-medium">{displayEventPrice(event.ticketPrice)}</dd>
          </div>
          <div>
            <dt className="text-secondary">Availability</dt>
            <dd className="font-medium">{event.availableSeats} seats available</dd>
          </div>
        </>
      )}
      {showCapacity && (
        <div><dt className="text-secondary">Total seats</dt><dd className="font-medium">{event.totalSeats}</dd></div>
      )}
    </dl>
  )
}

export const eventLinkStyle = 'inline-flex min-h-11 items-center rounded-md font-semibold text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
export const bookingSectionId = 'book-tickets'

export function EventCard({ event, asOf }: { event: TicketEvent; asOf: number }) {
  const title = useId()
  const { started } = useEventStart(event.eventDate)
  const start = Date.parse(event.eventDate)
  const unavailable = started || start <= asOf || event.availableSeats <= 0
  const detailPath = '/events/' + encodeURIComponent(event.id)
  const bookLabel = 'Book ' + event.name

  return (
    <article aria-labelledby={title} className="event-card">
      <EventArtwork category={event.category} />
      <div className="event-card-content">
        <div className="event-card-status">
          <span className="event-card-category" title={event.category}>{event.category}</span>
          <EventAvailability event={event} asOf={started ? Math.max(start, asOf) : asOf} />
        </div>
        <h2 id={title} className="event-card-title" title={event.name}>{event.name}</h2>
        <div className="event-card-meta">
          <p>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M7 3v4m10-4v4" /></svg>
            <span className="sr-only">Event date</span>
            <time dateTime={event.eventDate}>{formatCardDateTime(event.eventDate)}</time>
          </p>
          <p>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
            <span className="sr-only">Venue</span>
            <span className="event-card-venue" title={event.venue}>{event.venue}</span>
          </p>
        </div>
        <div className="event-card-footer">
          <div className="event-card-price">
            <span className="sr-only">Ticket price</span>
            <strong>{displayEventPrice(event.ticketPrice)}</strong>
            <span>{event.availableSeats} seats available</span>
          </div>
          <div className="event-card-actions">
            <Link className="event-card-link event-card-details" to={detailPath} aria-label={'View details for ' + event.name}>
              View details
            </Link>
            {unavailable ? (
              <button className="event-card-link" type="button" aria-label={bookLabel} disabled>Book</button>
            ) : (
              <Link className="event-card-link" to={detailPath + '#' + bookingSectionId} aria-label={bookLabel}>Book</Link>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

export function EventCardGrid({ events, asOf }: { events: TicketEvent[]; asOf: number }) {
  return (
    <div className="event-collection">
      <div className="event-grid">
        {events.map(event => <EventCard key={event.id} event={event} asOf={asOf} />)}
      </div>
    </div>
  )
}
