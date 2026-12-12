export type TicketEvent = {
  id: string
  eventCode: string
  name: string
  description?: string
  venue: string
  category: string
  eventDate: string
  ticketPrice: string
  totalSeats: number
  availableSeats: number
  createdAt: string
  updatedAt: string
}

export type EventFilters = Partial<Record<
  'name' | 'venue' | 'category' | 'startDate' | 'endDate' | 'minPrice' | 'maxPrice',
  string
>>

export type EventPagination = {
  total: number
  page: number
  limit: number
  totalPages: number
}

export type EventPageResult = { data: TicketEvent[]; meta: EventPagination }
