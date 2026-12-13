import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { request } from '../api/api-client'
import { useAuth } from '../auth/auth-context'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { Input } from '../components/Input'
import { LoadingState } from '../components/LoadingState'
import type { TicketEvent } from '../events/event-types'
import { useEventRequest } from '../events/use-event-request'
import { adminLink, mutationFailure, positiveSeats } from './event-admin'

const textFields = [['eventCode', 'Event code'], ['name', 'Event name'], ['venue', 'Venue'], ['category', 'Category']] as const
type Field = (typeof textFields)[number][0] | 'eventDate' | 'ticketPrice' | 'totalSeats' | 'description'
type Errors = Partial<Record<Field, string>>

function localInput(timestamp?: string) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 23)
}

function EventForm({ event }: { event?: TicketEvent }) {
  const { authenticatedRequest } = useAuth()
  const navigate = useNavigate()
  const operation = useRef<AbortController | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReturnType<typeof mutationFailure>>()
  const unavailable = event ? event.totalSeats - event.availableSeats : 0
  const initialDate = localInput(event?.eventDate)

  useEffect(() => () => operation.current?.abort(), [])

  async function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault()
    if (operation.current || failure?.uncertain) return
    const form = submission.currentTarget
    const data = new FormData(form)
    const next: Errors = {}
    const read = (key: Field) => String(data.get(key) ?? '')
    const validText = (value: string) => !value.includes('\u0000') && !/\p{Cs}/u.test(value)
    const text = Object.fromEntries(textFields.map(([key, label]) => {
      const value = read(key).trim()
      if (!value || !validText(value)) next[key] = 'Enter a valid ' + label.toLowerCase() + '.'
      return [key, value]
    }))
    const description = read('description')
    if (!validText(description)) next.description = 'Enter valid description text.'
    const enteredDate = read('eventDate')
    const parsed = new Date(enteredDate)
    const normalized = localInput(parsed.toJSON() ?? undefined)
    const date = event && normalized === initialDate ? new Date(event.eventDate) : parsed
    if (!(date.getTime() > Date.now()) || !enteredDate || !normalized.startsWith(enteredDate)) {
      next.eventDate = 'Enter a valid date and time in the future.'
    }
    const priceText = read('ticketPrice')
    const ticketPrice = Number(priceText)
    if (!/^\d+(?:\.\d{1,2})?$/.test(priceText) || ticketPrice > 9_999_999_999.99) {
      next.ticketPrice = 'Enter a nonnegative decimal price of at most 9999999999.99 with up to two decimal places.'
    }
    const totalSeats = positiveSeats(read('totalSeats'))
    if (totalSeats === undefined || totalSeats < unavailable) {
      next.totalSeats = 'Total seats must be a positive integer within capacity limits and cover all unavailable seats.'
    }
    setErrors(next)
    setFailure(undefined)
    const invalid = Object.keys(next)[0]
    if (invalid) {
      const control = form.elements.namedItem(invalid)
      if (control instanceof HTMLElement) control.focus()
      return
    }
    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    try {
      await authenticatedRequest<TicketEvent>(event ? '/api/events/' + encodeURIComponent(event.id) : '/api/events', {
        method: event ? 'PUT' : 'POST',
        signal: controller.signal,
        body: { ...text, description, eventDate: date.toISOString(), ticketPrice, totalSeats },
      })
      if (!controller.signal.aborted) navigate('/admin', {
        replace: true, state: { eventNotice: event ? 'updated' : 'created' },
      })
    } catch (error) {
      if (!controller.signal.aborted) setFailure(mutationFailure(error, event ? 'edit' : 'create'))
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null
        setPending(false)
      }
    }
  }

  return (
    <>
      {event && <p className="rounded-lg bg-background p-4 text-sm">
        Total seats: {event.totalSeats} · Available seats: {event.availableSeats} · Unavailable seats: {unavailable}
      </p>}
      {failure && <ErrorState message={failure.message} />}
      <form noValidate onSubmit={submit} className="space-y-5">
        <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
          {textFields.map(([key, label]) => <Input key={key} label={label} name={key} required defaultValue={event?.[key]} error={errors[key]} />)}
          <Input label="Event date and time (local)" name="eventDate" type="datetime-local" step="0.001" required
            defaultValue={initialDate} error={errors.eventDate} />
          <Input label="Ticket price" name="ticketPrice" inputMode="decimal" required defaultValue={event?.ticketPrice} error={errors.ticketPrice} />
          <Input label="Total seats" name="totalSeats" inputMode="numeric" required defaultValue={event?.totalSeats} error={errors.totalSeats} />
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="event-description" className="text-sm font-semibold">Description (optional)</label>
            <textarea id="event-description" name="description" defaultValue={event?.description}
              aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? 'event-description-error' : undefined}
              className="block min-h-24 w-full rounded-lg border border-secondary p-3 focus-visible:outline-2 focus-visible:outline-primary" />
            {errors.description && <p id="event-description-error" className="text-sm text-danger">{errors.description}</p>}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" isLoading={pending} disabled={failure?.uncertain}>{event ? 'Save changes' : 'Create event'}</Button>
          <Link to="/admin" className={adminLink}>{failure?.uncertain ? 'Return to events to verify' : 'Cancel'}</Link>
        </div>
      </form>
    </>
  )
}

function EditEvent({ id }: { id: string }) {
  const load = useCallback((signal: AbortSignal) =>
    request<TicketEvent>('/api/v1/events/' + encodeURIComponent(id), { signal }), [id])
  const { result, retry } = useEventRequest(load)
  if (result.status === 'ready') return <EventForm event={result.data} />
  if (result.status === 'loading') return <LoadingState message="Loading event…" />
  if (result.status === 'error' && result.notFound) {
    return <EmptyState title="Event not found" description="Return to the dashboard to see current events." />
  }
  return <ErrorState message="Could not load the event." retry={{ label: 'Try again', onClick: retry }} />
}

export function EventEditor() {
  const { id } = useParams()
  const { sessionVersion, user } = useAuth()
  return (
    <section className="max-w-4xl space-y-5">
      <Link to="/admin" className={adminLink}>Back to admin dashboard</Link>
      <div className="premium-panel space-y-6">
        <div className="page-heading">
          <h1>{id ? 'Edit event' : 'Create event'}</h1>
          <p>{id ? 'Update event information and capacity.' : 'Set the event details, ticket price and initial capacity.'}</p>
        </div>
        {id ? <EditEvent key={sessionVersion ?? user?.id} id={id} /> : <EventForm key={sessionVersion ?? user?.id} />}
      </div>
    </section>
  )
}
