import type { TicketEvent } from '../events/event-types'

export type Booking = {
  id: string
  bookingCode: string
  userId: string
  eventId: string
  quantity: number
  ticketPrice: string
  totalAmount: string
  status: 'CONFIRMED' | 'CANCELLED'
  createdAt: string
  updatedAt: string
}

export type HistoryBooking = Omit<Booking, 'userId' | 'updatedAt'> & {
  event: Pick<TicketEvent, 'id' | 'name' | 'venue' | 'eventDate'>
}
