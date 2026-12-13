import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { EventCard } from './EventCard'
import { eventFixture } from './event-test-fixtures'

const fixture = {
  ...eventFixture('a98c2e9c-b85c-4b64-bd97-c08f435edcde'),
  name: 'Pune Music Festival',
  eventDate: '2027-01-23T12:30:00.000Z',
  venue: 'Balewadi Stadium, Pune',
  ticketPrice: '1499.05',
  availableSeats: 12,
}
const beforeStart = Date.parse('2027-01-01T00:00:00Z')

function renderCard(event = fixture, asOf = beforeStart) {
  render(<MemoryRouter><EventCard event={event} asOf={asOf} /></MemoryRouter>)
  return screen.getByRole('article', { name: event.name })
}

it.each([
  ['  MuSiC  ', 'live-stage'],
  ['  cOMedy ', 'comedy-stage'],
  ['Technology', 'tech-conference'],
  ['Sports', 'cricket-stadium'],
  ['Food', 'street-food'],
  ['Workshops', 'event-fallback'],
])('uses local category artwork for %s', (category, filename) => {
  const image = renderCard({ ...fixture, category }).querySelector('img')
  expect(image).toHaveAttribute('src', '/art/' + filename + '.jpg')
  expect(image).toHaveAttribute('alt', '')
})

it('attempts the local fallback if category artwork fails and keeps the details link available', () => {
  const card = renderCard({ ...fixture, category: 'Music' })
  fireEvent.error(card.querySelector('img')!)
  expect(card.querySelector('img')).toHaveAttribute('src', '/art/event-fallback.jpg')
  fireEvent.error(card.querySelector('img')!)
  expect(card.querySelector('img')).toBeNull()
  expect(within(card).getByRole('link', { name: 'View details for Pune Music Festival' })).toHaveAttribute('href', '/events/' + fixture.id)
})

it('shows the same event instant in IST and preserves the exact decimal price', () => {
  const card = renderCard()
  const time = card.querySelector('time')
  expect(time).toHaveAttribute('datetime', fixture.eventDate)
  expect(time).toHaveTextContent(/23 Jan 2027,? 6:00 pm IST/i)
  expect(within(card).getByText('1499.05', { exact: true })).toBeVisible()
  expect(within(card).getByText('12 seats available')).toBeVisible()
})

it.each([
  ['Sold out', 0, beforeStart],
  ['Past event', 3, Date.parse(fixture.eventDate)],
])('preserves the %s state', (status, availableSeats, asOf) => {
  expect(within(renderCard({ ...fixture, availableSeats }, asOf)).getByText(status)).toBeVisible()
})

it.each([
  ['sold out', 0, beforeStart],
  ['already started', 3, Date.parse(fixture.eventDate)],
])('disables Book when the event is %s and still offers View details', (_, availableSeats, asOf) => {
  const card = within(renderCard({ ...fixture, availableSeats }, asOf))
  expect(card.getByRole('button', { name: 'Book Pune Music Festival' })).toBeDisabled()
  expect(card.queryByRole('link', { name: 'Book Pune Music Festival' })).not.toBeInTheDocument()
  expect(card.getByRole('link', { name: 'View details for Pune Music Festival' })).toHaveAttribute('href', '/events/' + fixture.id)
})

it('disables Book at event start while the card remains on screen', () => {
  vi.useFakeTimers()
  try {
    const start = Date.parse(fixture.eventDate)
    vi.setSystemTime(start - 1_000)
    const card = within(renderCard(fixture, start - 1_000))
    expect(card.getByRole('link', { name: 'Book Pune Music Festival' })).toBeVisible()

    act(() => vi.advanceTimersByTime(1_000))

    expect(card.getByRole('button', { name: 'Book Pune Music Festival' })).toBeDisabled()
    expect(card.getByText('Past event')).toBeVisible()
  } finally {
    vi.useRealTimers()
  }
})
