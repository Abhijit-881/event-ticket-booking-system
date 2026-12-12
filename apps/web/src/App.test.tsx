import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import App from './App'

it('renders the starter app and responds to a click', async () => {
  const user = userEvent.setup()
  render(<App />)

  expect(screen.getByRole('heading', { name: 'Get started' })).toBeVisible()

  const counter = screen.getByRole('button', { name: 'Count is 0' })
  await user.click(counter)

  expect(counter).toHaveAccessibleName('Count is 1')
})
