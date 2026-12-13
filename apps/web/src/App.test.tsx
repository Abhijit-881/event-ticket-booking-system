import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import App from './App'

it('starts the application and redirects an anonymous visitor to login', async () => {
  render(<App />)

  expect(await screen.findByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
  expect(window.location.pathname).toBe('/login')
})
