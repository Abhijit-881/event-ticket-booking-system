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
