import type { EventPageResult, TicketEvent } from './event-types'

export const emptyEventPage: EventPageResult = {
  data: [],
  meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
}

export function eventFixture(id: string): TicketEvent {
  return {
    id,
    eventCode: 'EVENT-001',
    name: 'Event ' + id.slice(0, 8),
    description: 'A synthetic event for routing tests.',
    venue: 'Civic Hall',
    category: 'Music',
    eventDate: '2090-05-01T14:00:00.000Z',
    ticketPrice: '19.95',
    totalSeats: 10,
    availableSeats: 7,
    createdAt: '2030-04-01T12:00:00.000Z',
    updatedAt: '2030-04-01T12:00:00.000Z',
  }
}
