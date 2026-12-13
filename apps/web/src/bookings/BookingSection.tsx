import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { ApiError } from '../api/api-client'
import { useAuth } from '../auth/auth-context'
import { Button } from '../components/Button'
import { ErrorState } from '../components/ErrorState'
import { Input } from '../components/Input'
import { LoadingState } from '../components/LoadingState'
import { StatusBadge } from '../components/StatusBadge'
import { bookingSectionId, eventLinkStyle } from '../events/EventCard'
import { displayEventPrice } from '../events/event-price'
import type { TicketEvent } from '../events/event-types'
import type { Booking } from './booking-types'

const maxTickets = 2_147_483_647
const uncertainBooking = 'Could not confirm the booking outcome. Check My Bookings before trying again.'

function estimatedPrice(price: string, tickets: number) {
  const [whole, fraction = ''] = price.split('.')
  const scale = Math.max(2, fraction.length)
  const units = BigInt(whole + fraction.padEnd(scale, '0')) * BigInt(tickets)
  const total = units.toString().padStart(scale + 1, '0')
  return total.slice(0, -scale) + '.' + total.slice(-scale)
}

function validQuantity(value: string, availableSeats: number) {
  if (!/^\d+$/.test(value)) return false
  const tickets = Number(value)
  return Number.isInteger(tickets) && tickets > 0 && tickets <= Math.min(availableSeats, maxTickets)
}

type InventoryState = 'loading' | 'ready' | 'error' | 'cancelled'

type BookingSectionProps = {
  event: TicketEvent
  started: boolean
  onStarted: () => void
  inventory: InventoryState
  refreshInventory: () => void
}

function BookingForm({ event, started, onStarted, inventory, refreshInventory }: BookingSectionProps) {
  const { authenticatedRequest } = useAuth()
  const heading = useId()
  const operation = useRef<AbortController | null>(null)
  const [quantity, setQuantity] = useState('1')
  const [pending, setPending] = useState(false)
  const [confirmation, setConfirmation] = useState<Booking>()
  const [feedback, setFeedback] = useState<{ message: string; uncertain?: boolean; gone?: boolean }>()
  const valid = validQuantity(quantity, event.availableSeats)
  const available = !started && event.availableSeats > 0
  const canSubmit = available && inventory === 'ready' && valid && !pending && !feedback?.gone && !feedback?.uncertain

  useEffect(() => () => operation.current?.abort(), [])

  async function submit(form: FormEvent<HTMLFormElement>) {
    form.preventDefault()
    if (operation.current || !canSubmit) return
    if (Date.parse(event.eventDate) <= Date.now()) {
      onStarted()
      return
    }

    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    setFeedback(undefined)
    setConfirmation(undefined)
    try {
      const booking = await authenticatedRequest<Booking>('/api/events/' + encodeURIComponent(event.id) + '/book', {
        method: 'POST',
        body: { tickets: Number(quantity) },
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setConfirmation(booking)
      refreshInventory()
    } catch (error) {
      if (controller.signal.aborted) return
      const status = error instanceof ApiError ? error.status : undefined
      switch (status) {
        case 400:
          setFeedback({ message: 'Invalid booking request. Check the ticket quantity.' })
          break
        case 401:
          setFeedback({ message: 'Your session expired. Sign in to book tickets.' })
          break
        case 403:
          setFeedback({ message: 'You do not have permission to book this event.' })
          break
        case 404:
          setFeedback({ message: 'Event not found. It may no longer be available.', gone: true })
          break
        case 409:
          setFeedback({ message: 'Event availability changed. Check the latest seats and start time.' })
          refreshInventory()
          break
        case 429:
          setFeedback({ message: 'Too many requests. Please try again later.' })
          break
        default:
          setFeedback({ message: uncertainBooking, uncertain: true })
      }
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null
        setPending(false)
      }
    }
  }

  return (
    <section id={bookingSectionId} tabIndex={-1} aria-labelledby={heading} className="space-y-4 rounded-xl border border-divider bg-background p-4 sm:p-5">
      <h2 id={heading} className="text-xl font-bold">Book tickets</h2>
      <p className="text-sm text-secondary">
        {inventory === 'ready' ? event.availableSeats + ' seats available' : 'Seat availability pending'} · {displayEventPrice(event.ticketPrice)} per ticket
      </p>
      {confirmation && (
        <div role="status" className="space-y-2 rounded-lg border border-success/30 bg-success/10 p-4 text-sm">
          <h3 className="font-bold">Booking confirmed</h3>
          <p className="wrap-anywhere">Booking code: {confirmation.bookingCode}</p>
          <p>{confirmation.quantity} {confirmation.quantity === 1 ? 'ticket' : 'tickets'}</p>
          <p>Booking total: {confirmation.totalAmount}</p>
          <StatusBadge status={confirmation.status === 'CONFIRMED' ? 'confirmed' : 'cancelled'} />
          <div><Link className={eventLinkStyle} to="/bookings">My Bookings</Link></div>
        </div>
      )}
      {feedback && (
        <ErrorState message={feedback.message} />
      )}
      {feedback?.uncertain && <Link className={eventLinkStyle} to="/bookings">My Bookings</Link>}
      {inventory === 'loading' && <LoadingState message="Refreshing seat availability…" />}
      {(inventory === 'error' || inventory === 'cancelled') && (
        <p role="status" className="text-sm">
          Could not refresh seat availability.{' '}
          <button type="button" className={eventLinkStyle} onClick={refreshInventory}>Refresh availability</button>
        </p>
      )}
      {available && !feedback?.gone && (
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 sm:items-end">
          <Input label="Ticket quantity" name="tickets" inputMode="numeric" value={quantity}
            onChange={(change) => setQuantity(change.target.value)}
            disabled={inventory !== 'ready' || pending}
            error={valid || inventory !== 'ready' ? undefined : 'Enter a whole number within the available seats.'} />
          <div className="space-y-2">
            <p className="text-sm font-medium" aria-live="polite">
              Estimated total: {valid ? estimatedPrice(event.ticketPrice, Number(quantity)) : '—'}
            </p>
            <Button type="submit" className="w-full" isLoading={pending} disabled={!canSubmit}>Book tickets</Button>
          </div>
        </form>
      )}
    </section>
  )
}

export function BookingSection(props: BookingSectionProps) {
  const { isAuthenticated, accessToken, sessionVersion } = useAuth()
  const { pathname, search, hash } = useLocation()

  useEffect(() => {
    if (hash === '#' + bookingSectionId) document.getElementById(bookingSectionId)?.focus()
  }, [hash, isAuthenticated])

  if (!isAuthenticated) {
    return !props.started && props.event.availableSeats > 0 ? (
      <Link id={bookingSectionId} className={eventLinkStyle} to="/login" state={{ from: pathname + search + hash }}>Sign in to book tickets</Link>
    ) : null
  }
  return <BookingForm key={sessionVersion ?? accessToken} {...props} />
}
