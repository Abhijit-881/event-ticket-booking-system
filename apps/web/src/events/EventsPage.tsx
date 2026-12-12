import { useCallback, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/auth-context'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { Input } from '../components/Input'
import { LoadingState } from '../components/LoadingState'
import { EventCard } from './EventCard'
import type { EventFilters, EventPageResult } from './event-types'
import { useEventRequest } from './use-event-request'

const fields = [
  ['name', 'Event name', 'text'],
  ['venue', 'Venue', 'text'],
  ['category', 'Category', 'text'],
  ['startDate', 'Start date', 'date'],
  ['endDate', 'End date', 'date'],
  ['minPrice', 'Minimum price', 'text'],
  ['maxPrice', 'Maximum price', 'text'],
] as const

function decimalGreaterThan(left: string, right: string) {
  const [leftWhole, leftFraction = ''] = left.split('.')
  const [rightWhole, rightFraction = ''] = right.split('.')
  const a = BigInt(leftWhole)
  const b = BigInt(rightWhole)
  const digits = Math.max(leftFraction.length, rightFraction.length)
  return a === b ? leftFraction.padEnd(digits, '0') > rightFraction.padEnd(digits, '0') : a > b
}

function filterError({ startDate, endDate, minPrice, maxPrice }: EventFilters) {
  if ([startDate, endDate].some((date) => date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
    return 'Enter a valid start or end date.'
  }
  if (startDate && endDate && startDate > endDate) return 'Start date must be on or before end date.'
  if ([minPrice, maxPrice].some((price) => price && !/^\d+(?:\.\d+)?$/.test(price))) {
    return 'Prices must be nonnegative decimal amounts.'
  }
  if (minPrice && maxPrice && decimalGreaterThan(minPrice, maxPrice)) {
    return 'Minimum price must be less than or equal to maximum price.'
  }
}

const defaultSelection = { filters: {} as EventFilters, page: 1, limit: 20 }

export function EventsPage() {
  const { authenticatedRequest } = useAuth()
  const [selection, setSelection] = useState(defaultSelection)
  const [validation, setValidation] = useState<string>()
  const hasFilters = Object.keys(selection.filters).length > 0
  const load = useCallback((signal: AbortSignal) =>
    authenticatedRequest<EventPageResult>(hasFilters ? '/api/events/search' : '/api/events', {
      signal, query: { ...selection.filters, page: selection.page, limit: selection.limit },
    }), [authenticatedRequest, hasFilters, selection])
  const { result, retry } = useEventRequest(load)

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const filters: EventFilters = {}
    for (const [key] of fields) {
      const value = String(data.get(key) ?? '').trim()
      if (value) filters[key] = value
    }
    const error = filterError(filters)
    setValidation(error)
    if (!error) setSelection({ ...defaultSelection, filters })
  }

  function clear() {
    setValidation(undefined)
    setSelection({ ...defaultSelection })
  }

  function changePage(page: number, limit: number) {
    setSelection((current) => ({ ...current, page, limit }))
  }

  return (
    <section className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Events</h1>
      <form aria-label="Filter events" onSubmit={apply} onReset={clear} className="space-y-4 rounded-xl border border-divider bg-surface p-5">
        {validation && <p role="alert" className="text-sm font-medium text-danger">{validation}</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {fields.map(([name, label, type]) => (
            <Input key={name} name={name} label={label} type={type} className="min-w-0"
              inputMode={name.endsWith('Price') ? 'decimal' : undefined} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit">Apply filters</Button>
          <button type="reset" className="min-h-11 rounded-lg px-4 text-sm font-semibold text-primary hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Clear filters</button>
        </div>
      </form>
      {result.status === 'loading' && <LoadingState message="Loading events…" />}
      {result.status === 'error' && <ErrorState message="Could not load events." retry={{ label: 'Try again', onClick: retry }} />}
      {result.status === 'ready' && (result.data.data.length ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.data.data.map((event) => <EventCard key={event.id} event={event} asOf={result.loadedAt} />)}
          </div>
          <nav aria-label="Event pagination" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-divider bg-surface p-4">
            <p className="text-sm font-medium">Page {result.data.meta.page} of {result.data.meta.totalPages}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={result.data.meta.page <= 1}
                onClick={() => changePage(result.data.meta.page - 1, result.data.meta.limit)}>Previous</Button>
              <Button type="button" disabled={result.data.meta.page >= result.data.meta.totalPages}
                onClick={() => changePage(result.data.meta.page + 1, result.data.meta.limit)}>Next</Button>
            </div>
          </nav>
        </>
      ) : (
        <EmptyState title={hasFilters ? 'No events match your filters' : 'No upcoming events'}
          description={hasFilters ? 'Change your filters to see more events.' : 'Check back for new events.'} />
      ))}
    </section>
  )
}
