import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { formatUtcDateTime } from '../events/event-date'
import type { EventPageResult, TicketEvent } from '../events/event-types'
import { useEventRequest } from '../events/use-event-request'
import { EventActionDialog, type EventAction } from './EventActionDialog'
import { adminLink, mutationFailure } from './event-admin'

type View = 'dashboard' | 'events' | 'seats'

function ManagedEvent({ event, disabled, select, seatsOnly }: {
  event: TicketEvent
  seatsOnly: boolean
  disabled: boolean
  select: (action: EventAction) => void
}) {
  const id = useId()
  return (
    <article aria-labelledby={id} className="premium-panel flex min-w-0 flex-col gap-4">
      <div>
        <p className="text-sm text-secondary wrap-anywhere">{event.eventCode}</p>
        <h3 id={id} className="text-xl font-bold wrap-anywhere">{event.name}</h3>
        <p className="text-sm wrap-anywhere">{event.venue} · {event.category}</p>
        <time dateTime={event.eventDate} className="text-sm text-secondary">{formatUtcDateTime(event.eventDate)}</time>
      </div>
      <div className="space-y-1 rounded-lg bg-background p-3 text-sm">
        <p>Total seats: {event.totalSeats}</p>
        <p>Available seats: {event.availableSeats}</p>
        <p>Unavailable seats: {event.totalSeats - event.availableSeats}</p>
      </div>
      <div className="mt-auto flex flex-wrap gap-2 border-t border-divider pt-3">
        {!seatsOnly && <Link to={'/admin/events/' + encodeURIComponent(event.id) + '/edit'} className={adminLink}>Edit</Link>}
        <Button type="button" disabled={disabled} onClick={(e) => select({ type: 'seats', event, trigger: e.currentTarget })}>Add seats</Button>
        {!seatsOnly && <button type="button" disabled={disabled} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger focus-visible:outline-2 disabled:opacity-60"
          onClick={(e) => select({ type: 'delete', event, trigger: e.currentTarget })}>Delete</button>}
      </div>
    </article>
  )
}

type Change = { event: TicketEvent; before: EventPageResult } | { deleted: true }

function Dashboard({ view }: { view: View }) {
  const { authenticatedRequest } = useAuth()
  const { state } = useLocation()
  const heading = useRef<HTMLHeadingElement>(null)
  const operation = useRef<AbortController | null>(null)
  const [page, setPage] = useState(1)
  const [action, setAction] = useState<EventAction>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [changes, setChanges] = useState<Record<string, Change>>({})
  const [unverified, setUnverified] = useState<Record<string, EventPageResult>>({})
  const load = useCallback((signal: AbortSignal) =>
    authenticatedRequest<EventPageResult>('/api/events', { signal, query: { page, limit: 20 } }), [authenticatedRequest, page])
  const { result, lastReady, retry } = useEventRequest(load)
  if (result.status === 'ready') {
    const lastPage = Math.max(1, result.data.meta.totalPages)
    // An external deletion can make the current page invalid between reads.
    if (page > lastPage) setPage(lastPage)
  }
  const snapshot = result.status === 'ready' ? result : lastReady
  const data = snapshot?.data
  const rows = (data?.data ?? []).flatMap((event) => {
    const change = changes[event.id]
    if (!change) return [event]
    if ('deleted' in change) return []
    return [change.before === data ? change.event : event]
  })
  const routeNotice = state?.eventNotice === 'created' ? 'Event created.'
    : state?.eventNotice === 'updated' ? 'Event updated.' : undefined

  useEffect(() => () => operation.current?.abort(), [])

  async function commitAction(seats?: number) {
    if (!action || operation.current || result.status !== 'ready' || unverified[action.event.id] === result.data) return
    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    setError(undefined)
    setNotice(undefined)
    const { id } = action.event
    const path = '/api/events/' + encodeURIComponent(id)
    const before = result.data
    try {
      if (action.type === 'delete') {
        await authenticatedRequest<void>(path, { method: 'DELETE', signal: controller.signal })
        if (controller.signal.aborted) return
        setChanges((old) => ({ ...old, [id]: { deleted: true } }))
        setNotice('Event deleted.')
        if (rows.length === 1 && page > 1) setPage(page - 1)
        else retry()
      } else {
        const updated = await authenticatedRequest<TicketEvent>(path + '/add-seats', {
          method: 'POST', body: { seats }, signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (updated?.id !== id) throw new Error('Unexpected seat response')
        setChanges((old) => ({ ...old, [id]: { event: updated, before } }))
        setNotice('Seats added.')
      }
    } catch (failure) {
      if (controller.signal.aborted) return
      const feedback = mutationFailure(failure, action.type)
      setError(feedback.message)
      if (feedback.uncertain) setUnverified((old) => ({ ...old, [id]: before }))
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null
        setPending(false)
        setAction(undefined)
      }
    }
  }

  return (
    <section className="space-y-6">
      <header className="page-heading flex flex-wrap items-center justify-between gap-3">
        <h1 tabIndex={-1} ref={heading}>{view === 'dashboard' ? 'Admin dashboard' : view === 'events' ? 'Manage Events' : 'Manage Seats'}</h1>
        {view !== 'seats' && <Link to="/admin/events/new" className="hero-action">Create event</Link>}
      </header>
      {view === 'dashboard' && result.status === 'ready' && (
        <dl className="metric-grid">
          <div className="metric-card"><dt>Upcoming events</dt><dd>{result.data.meta.total}</dd></div>
          <div className="metric-card"><dt>Total seats on this page</dt><dd>{rows.reduce((sum, event) => sum + event.totalSeats, 0)}</dd></div>
          <div className="metric-card"><dt>Available seats on this page</dt><dd>{rows.reduce((sum, event) => sum + event.availableSeats, 0)}</dd></div>
        </dl>
      )}
      <div className="section-heading">
        <h2 className="text-xl font-bold">Upcoming events</h2>
        {data && <Button type="button" disabled={pending || result.status === 'loading'} onClick={retry}>Refresh events</Button>}
      </div>
      {(notice ?? routeNotice) && <p role="status" className="rounded-lg bg-success/10 p-3 text-sm">{notice ?? routeNotice}</p>}
      {error && <ErrorState message={error} />}
      {result.status === 'loading' && <LoadingState message="Loading upcoming events…" />}
      {result.status === 'error' && <ErrorState message="Could not load events."
        retry={data ? undefined : { label: 'Try again', onClick: retry }} />}
      {result.status === 'cancelled' && !data && <Button type="button" onClick={retry}>Refresh events</Button>}
      {result.status === 'ready' && !rows.length && <EmptyState title="No upcoming events" description="Create an event to start selling tickets." />}
      <div className="management-grid">
        {rows.map((event) => <ManagedEvent key={event.id} event={event} select={setAction} seatsOnly={view === 'seats'}
          disabled={pending || result.status !== 'ready' || unverified[event.id] === data} />)}
      </div>
      {data && (data.meta.totalPages > 0 || page > 1) && (
        <nav aria-label="Event pagination" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">Page {Math.min(page, data.meta.totalPages || 1)} of {data.meta.totalPages || 1}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={page <= 1 || pending || result.status === 'loading'} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button type="button" disabled={page >= data.meta.totalPages || pending || result.status === 'loading'} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </nav>
      )}
      {action && <EventActionDialog action={action} pending={pending} fallback={heading}
        onDismiss={() => setAction(undefined)} onConfirm={(seats) => void commitAction(seats)} />}
    </section>
  )
}

export function AdminDashboard({ view = 'dashboard' }: { view?: View }) {
  const { user, sessionVersion } = useAuth()
  return <Dashboard key={String(sessionVersion ?? user?.id) + view} view={view} />
}
