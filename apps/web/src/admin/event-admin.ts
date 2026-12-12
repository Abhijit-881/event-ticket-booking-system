import { ApiError } from '../api/api-client'

export const seatLimit = 2_147_483_647
export const adminLink = 'inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

export function positiveSeats(value: string, limit = seatLimit) {
  const seats = Number(value)
  return /^\d+$/.test(value) && Number.isSafeInteger(seats) && seats >= 1 && seats <= limit ? seats : undefined
}

type Operation = 'create' | 'edit' | 'delete' | 'seats'

export function mutationFailure(error: unknown, operation: Operation) {
  const status = error instanceof ApiError ? error.status : undefined
  switch (status) {
    case 400:
      return { message: operation === 'seats' || operation === 'edit'
        ? 'Check the seat capacity and event details against the latest inventory.'
        : 'Review the event fields and correct any invalid values.' }
    case 401: return { message: 'Your session expired. Sign in to continue.' }
    case 403: return { message: 'You do not have permission to perform this action.' }
    case 404: return { message: 'Event not found. Refresh events to verify availability.' }
    case 409:
      return { message: operation === 'delete'
        ? 'Events with existing booking records cannot be deleted, including cancelled bookings.'
        : operation === 'seats' ? 'Seat capacity changed. Refresh events before trying again.'
          : 'That event code is already in use.' }
    case 429: return { message: 'Too many requests. Please try again later.' }
    default:
      return { uncertain: true, message: operation === 'create'
        ? 'Could not verify creation. Refresh events and check the unique event code before trying again.'
        : 'Could not verify the outcome. Refresh events and check the current event state before trying again.' }
  }
}
