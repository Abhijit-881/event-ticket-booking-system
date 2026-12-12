import { useId, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '../components/Button'
import { StatusBadge } from '../components/StatusBadge'
import { eventLinkStyle } from '../events/EventCard'
import { formatUtcDateTime } from '../events/event-date'
import { formatDecimalAmount } from '../events/event-price'
import { useEventStart } from '../events/use-event-start'
import type { HistoryBooking } from './booking-types'

type Props = {
  booking: HistoryBooking
  loadedAt: number
  cancellationDisabled: boolean
  onCancel: (event: MouseEvent<HTMLButtonElement>) => void
}

export function BookingCard({ booking, loadedAt, cancellationDisabled, onCancel }: Props) {
  const heading = useId()
  const { started } = useEventStart(booking.status === 'CONFIRMED' ? booking.event.eventDate : undefined)
  const canCancel = booking.status === 'CONFIRMED' && !started && Date.parse(booking.event.eventDate) > loadedAt

  return (
    <article aria-labelledby={heading} className="flex min-w-0 flex-col gap-4 rounded-xl border border-divider bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={heading} className="text-xl font-bold wrap-anywhere">{booking.event.name}</h3>
        <StatusBadge status={booking.status === 'CONFIRMED' ? 'confirmed' : 'cancelled'} />
      </div>
      <p className="text-sm text-secondary wrap-anywhere">Booking code: {booking.bookingCode}</p>
      <dl className="grid grid-cols-2 gap-4 text-sm">
        <div className="col-span-2">
          <dt className="text-secondary">Venue</dt>
          <dd className="font-medium wrap-anywhere">{booking.event.venue}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-secondary">Event date</dt>
          <dd className="font-medium"><time dateTime={booking.event.eventDate}>{formatUtcDateTime(booking.event.eventDate)}</time></dd>
        </div>
        <div>
          <dt className="text-secondary">Tickets</dt>
          <dd className="font-medium">{booking.quantity}</dd>
        </div>
        <div>
          <dt className="text-secondary">Price per ticket</dt>
          <dd className="font-medium">{formatDecimalAmount(booking.ticketPrice)}</dd>
        </div>
        <div>
          <dt className="text-secondary">Booking total</dt>
          <dd className="font-medium wrap-anywhere">{formatDecimalAmount(booking.totalAmount)}</dd>
        </div>
        <div>
          <dt className="text-secondary">Booked on</dt>
          <dd className="font-medium"><time dateTime={booking.createdAt}>{formatUtcDateTime(booking.createdAt)}</time></dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-divider pt-3">
        <Link className={eventLinkStyle} to={'/events/' + encodeURIComponent(booking.eventId)}>View event</Link>
        {canCancel && <Button type="button" onClick={onCancel} disabled={cancellationDisabled}>Cancel booking</Button>}
      </div>
    </article>
  )
}
