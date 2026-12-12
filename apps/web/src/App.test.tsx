import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import App from './App'

it('starts the application and redirects the browser to events', async () => {
  render(<App />)

  expect(await screen.findByRole('heading', { name: 'Events', level: 1 })).toBeVisible()
  expect(window.location.pathname).toBe('/events')
})
