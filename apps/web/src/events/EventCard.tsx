import { useId } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '../components/StatusBadge'
import { displayEventPrice } from './event-price'
import type { TicketEvent } from './event-types'

const utcDateTime = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'UTC', timeZoneName: 'short',
})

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
        <dd className="font-medium"><time dateTime={event.eventDate}>{utcDateTime.format(new Date(event.eventDate))}</time></dd>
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

export function EventCard({ event, asOf }: { event: TicketEvent; asOf: number }) {
  const title = useId()
  return (
    <article aria-labelledby={title} className="flex min-w-0 flex-col gap-4 rounded-xl border border-divider bg-surface p-5">
      <EventAvailability event={event} asOf={asOf} />
      <h2 id={title} className="text-xl font-bold tracking-tight wrap-anywhere">{event.name}</h2>
      <EventFacts event={event} />
      <div className="mt-auto border-t border-divider pt-2">
        <Link className={eventLinkStyle} to={'/events/' + event.id} aria-label={'View details for ' + event.name}>
          View details
        </Link>
      </div>
    </article>
  )
}
