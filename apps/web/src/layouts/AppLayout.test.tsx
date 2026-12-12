import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { AppLayout } from './AppLayout'

it('puts the page heading and content inside a main landmark', () => {
  render(
    <AppLayout>
      <h1>Upcoming events</h1>
      <p>Find a concert near you</p>
    </AppLayout>,
  )

  const main = within(screen.getByRole('main'))
  expect(
    main.getByRole('heading', { level: 1, name: 'Upcoming events' }),
  ).toBeVisible()
  expect(main.getByText('Find a concert near you')).toBeVisible()
})

it('exposes shared header content in a banner separate from the main landmark', () => {
  render(
    <AppLayout header={<a href="/">Ticket Booking</a>}>
      <h1>My bookings</h1>
    </AppLayout>,
  )

  expect(
    within(screen.getByRole('banner')).getByRole('link', { name: 'Ticket Booking' }),
  ).toBeVisible()
  expect(
    within(screen.getByRole('main')).getByRole('heading', { name: 'My bookings' }),
  ).toBeVisible()
})
