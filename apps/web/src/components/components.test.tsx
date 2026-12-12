import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { EmptyState } from './EmptyState'
import { ErrorState } from './ErrorState'
import { Input } from './Input'
import { LoadingState } from './LoadingState'
import { StatusBadge } from './StatusBadge'

describe('Button', () => {
  it('renders a button with its accessible label', () => {
    render(<Button>Save event</Button>)

    expect(screen.getByRole('button', { name: 'Save event' })).toBeVisible()
  })

  it('calls its click handler', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Save event</Button>)

    await user.click(screen.getByRole('button', { name: 'Save event' }))

    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('is disabled and ignores clicks when disabled', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick}>
        Save event
      </Button>,
    )

    const button = screen.getByRole('button', { name: 'Save event' })
    expect(button).toBeDisabled()
    await user.click(button)

    expect(onClick).not.toHaveBeenCalled()
  })

  it('announces its busy state and blocks repeated clicks while loading', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <Button isLoading onClick={onClick}>
        Save event
      </Button>,
    )

    const button = screen.getByRole('button', { busy: true })
    expect(button).toHaveAccessibleName()
    expect(button).toBeDisabled()
    await user.dblClick(button)

    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('Input', () => {
  it('associates a visible label with the input', () => {
    render(<Input label="Event name" />)

    expect(screen.getByText('Event name')).toBeVisible()
    expect(screen.getByLabelText('Event name')).toBe(
      screen.getByRole('textbox', { name: 'Event name' }),
    )
  })

  it('accepts text typed by the user', async () => {
    const user = userEvent.setup()
    render(<Input label="Event name" />)

    const input = screen.getByRole('textbox', { name: 'Event name' })
    await user.type(input, 'Evening concert')

    expect(input).toHaveValue('Evening concert')
  })

  it('displays the error and connects it to the invalid field', () => {
    render(<Input label="Event name" error="Enter an event name" />)

    expect(screen.getByText('Enter an event name')).toBeVisible()
    const input = screen.getByRole('textbox', { name: 'Event name' })
    expect(input).toBeInvalid()
    expect(input).toHaveAccessibleDescription('Enter an event name')
  })

  it('supports the disabled state', async () => {
    const user = userEvent.setup()
    render(<Input disabled label="Event name" />)

    const input = screen.getByRole('textbox', { name: 'Event name' })
    expect(input).toBeDisabled()
    await user.type(input, 'Evening concert')

    expect(input).toHaveValue('')
  })

  it('supports the required state', () => {
    render(<Input required label="Event name" />)

    expect(screen.getByRole('textbox', { name: 'Event name' })).toBeRequired()
  })
})

describe('LoadingState', () => {
  it('exposes the loading message in a status region', () => {
    render(<LoadingState message="Loading events" />)

    const status = screen.getByRole('status')
    expect(status).toBeVisible()
    expect(status).toHaveTextContent('Loading events')
  })
})

describe('ErrorState', () => {
  it('announces an error without requiring a retry action', () => {
    render(<ErrorState message="Events could not be loaded" />)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Events could not be loaded',
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('runs the optional retry action when selected', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <ErrorState
        message="Events could not be loaded"
        retry={{ label: 'Try again', onClick }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('EmptyState', () => {
  it('renders a heading and description without requiring an action', () => {
    render(
      <EmptyState title="No bookings" description="Your bookings will appear here" />,
    )

    expect(screen.getByRole('heading', { name: 'No bookings' })).toBeVisible()
    expect(screen.getByText('Your bookings will appear here')).toBeVisible()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('runs the optional action when selected', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <EmptyState
        title="No bookings"
        description="Your bookings will appear here"
        action={{ label: 'Browse events', onClick }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Browse events' }))

    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('StatusBadge', () => {
  it.each([
    ['confirmed', 'Confirmed'],
    ['cancelled', 'Cancelled'],
    ['available', 'Available'],
    ['sold-out', 'Sold out'],
  ] as const)('shows meaningful text for the %s status', (status, label) => {
    render(<StatusBadge status={status} />)

    expect(screen.getByText(label)).toBeVisible()
  })
})
