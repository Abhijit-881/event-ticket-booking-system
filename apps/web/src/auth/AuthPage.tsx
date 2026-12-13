import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, matchPath, useLocation, useNavigate } from 'react-router'
import { ApiError, request } from '../api/api-client'
import { Button } from '../components/Button'
import { ErrorState } from '../components/ErrorState'
import { Input } from '../components/Input'
import { useAuth } from './auth-context'

type FormErrors = Partial<Record<'name' | 'email' | 'password', string>>

function returnPath(value: unknown, fallback: string) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') ||
    /[\\\p{Cc}\s]|%(?![a-f\d]{2})/iu.test(value)) {
    return fallback
  }
  const pathname = value.split(/[?#]/, 1)[0]
  if (new URL(value, 'https://app.invalid').pathname !== pathname) return fallback
  const routePath = pathname.replace(/\/+$/, '')
  const eventDetail = /^\/events\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(routePath)
  if (eventDetail || ['/dashboard', '/events', '/bookings', '/account', '/admin', '/admin/events', '/admin/seats', '/admin/events/new'].includes(routePath) ||
    (matchPath('/admin/events/:id/edit', pathname) && !/%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(pathname))) {
    return value
  }
  return fallback
}

function errorMessage(error: unknown, registering: boolean) {
  if (error instanceof ApiError) {
    if (error.kind === 'aborted') return undefined
    if (error.kind === 'network') return 'Could not reach the server. Please try again.'
    if (error.status === 429) return 'Too many requests. Please try again later.'
    if (!registering && error.status === 401) return 'Invalid email or password.'
    if (registering && error.status === 409) return 'This email is already registered.'
    if (error.status === 400) {
      return registering ? 'Check your name, email and password and try again.' : 'Check your email and password and try again.'
    }
  }
  return registering ? 'Could not create your account. Please try again.' : 'Could not log in. Please try again.'
}

export function AuthPage({ registering = false }: { registering?: boolean }) {
  const { login } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const submission = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})
  const [notice, setNotice] = useState<string>()
  const title = registering ? 'Create account' : 'Log in'

  useEffect(() => () => submission.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submission.current) return

    const form = event.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name') ?? '').trim()
    const email = String(data.get('email') ?? '').trim()
    const password = String(data.get('password') ?? '')
    const nextErrors: FormErrors = {}
    if (registering && (!name || /\p{Cs}/u.test(name))) nextErrors.name = 'Enter a valid name.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /\p{Cs}/u.test(email)) {
      nextErrors.email = 'Enter a valid email address.'
    }
    if (!password) {
      nextErrors.password = 'Enter your password.'
    } else if (registering && (Array.from(password).length < 8 || /\p{Cs}/u.test(password))) {
      nextErrors.password = 'Enter a valid password with at least 8 characters.'
    } else if (registering && new TextEncoder().encode(password).length > 72) {
      nextErrors.password = 'Use a password of at most 72 UTF-8 bytes.'
    }
    setErrors(nextErrors)
    setNotice(undefined)
    const invalidField = Object.keys(nextErrors)[0]
    if (invalidField) {
      const input = form.elements.namedItem(invalidField)
      if (input instanceof HTMLInputElement) input.focus()
      return
    }

    const controller = new AbortController()
    submission.current = controller
    setPending(true)
    try {
      if (registering) {
        await request('/api/auth/register', { method: 'POST', body: { name, email, password }, signal: controller.signal })
        if (controller.signal.aborted) return
        navigate('/login', { replace: true, state: { registered: true } })
      } else {
        const user = await login({ email, password }, controller.signal)
        if (controller.signal.aborted) return
        navigate(returnPath(state?.from, user.role === 'ADMIN' ? '/admin' : '/events'), { replace: true })
      }
    } catch (error) {
      if (!controller.signal.aborted) setNotice(errorMessage(error, registering))
    } finally {
      submission.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <section className="auth-scene">
      <div className="auth-intro">
        <p className="text-3xl font-bold tracking-tight sm:text-4xl">Find your next live event</p>
        <p>Explore concerts, workshops and more, then keep all your tickets in one place.</p>
      </div>
      <div className="auth-form space-y-6">
        <div className="page-heading">
          <h1>{title}</h1>
          <p>{registering ? 'Create your customer account to start booking tickets.' : 'Sign in to browse events and manage your tickets.'}</p>
        </div>
        {!registering && state?.registered === true && (
          <p role="status" className="rounded-lg bg-success/10 p-3 text-sm">Your account is ready. Log in to continue.</p>
        )}
        {notice && <ErrorState message={notice} />}
        <form className="space-y-4" noValidate onSubmit={submit}>
          {registering && <Input label="Name" name="name" autoComplete="name" required error={errors.name} />}
          <Input label="Email" name="email" type="email" autoComplete="email" required error={errors.email} />
          <Input label="Password" name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} required error={errors.password} />
          <Button type="submit" className="w-full" isLoading={pending}>{title}</Button>
        </form>
        <p className="text-sm">
          {registering ? 'Already have an account? ' : 'New to Incubyte Tickets? '}
          <Link className="rounded-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" to={registering ? '/login' : '/register'}>
            {registering ? 'Log in' : 'Create account'}
          </Link>
        </p>
      </div>
    </section>
  )
}
