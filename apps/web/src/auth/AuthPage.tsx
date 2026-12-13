import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, matchPath, useLocation, useNavigate, useNavigationType } from 'react-router'
import { ApiError, request } from '../api/api-client'
import { Button } from '../components/Button'
import { ErrorState } from '../components/ErrorState'
import { Input } from '../components/Input'
import { useAuth, type AuthUser } from './auth-context'
import { HoloPass } from './HoloPass'
import './holographic-login.css'

type FormErrors = Partial<Record<'name' | 'email' | 'password', string>>
const linkStyle = 'rounded-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

function returnPath(value: unknown, role: AuthUser['role']) {
  const fallback = role === 'ADMIN' ? '/admin' : '/dashboard'
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') ||
    /[\\\p{Cc}\s]|%(?![a-f\d]{2})/iu.test(value)) {
    return fallback
  }
  const pathname = value.split(/[?#]/, 1)[0]
  if (new URL(value, 'https://app.invalid').pathname !== pathname) return fallback
  const routePath = pathname.replace(/\/+$/, '')
  const eventDetail = /^\/events\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(routePath)
  if (role === 'ADMIN') {
    const adminPage = ['/admin', '/admin/events', '/admin/seats', '/admin/events/new', '/admin/account'].includes(routePath)
    const edit = matchPath('/admin/events/:id/edit', pathname)
    return adminPage || (edit && !/%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(pathname)) ? value : fallback
  }
  return eventDetail || ['/dashboard', '/events', '/bookings', '/account'].includes(routePath) ? value : fallback
}

function errorMessage(error: unknown, registering: boolean, admin: boolean) {
  if (error instanceof ApiError) {
    if (error.kind === 'aborted') return undefined
    if (error.kind === 'network') return 'Could not reach the server. Please try again.'
    if (error.status === 429) return 'Too many requests. Please try again later.'
    if (admin && (error.status === 401 || error.status === 403)) return 'Invalid administrator credentials.'
    if (!registering && error.status === 401) return 'Invalid email or password.'
    if (registering && error.status === 409) return 'This email is already registered.'
    if (error.status === 400) {
      return registering ? 'Check your name, email and password and try again.' : 'Check your email and password and try again.'
    }
  }
  return registering ? 'Could not create your account. Please try again.' : 'Could not log in. Please try again.'
}

export function AuthPage({ mode = 'customer' }: { mode?: 'customer' | 'admin' | 'register' }) {
  const registering = mode === 'register'
  const admin = mode === 'admin'
  const { login, explicitlyLoggedOut } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const navigationType = useNavigationType()
  const from = explicitlyLoggedOut && navigationType === 'POP' ? undefined : state?.from
  const submission = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})
  const [notice, setNotice] = useState<string>()
  const [showPassword, setShowPassword] = useState(false)
  const passwordId = useId()
  const title = registering ? 'Create account' : admin ? 'Admin Login' : 'Customer Login'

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
        const user = await login({ email, password }, controller.signal, admin ? 'ADMIN' : undefined)
        if (controller.signal.aborted) return
        navigate(returnPath(from, user.role), { replace: true })
      }
    } catch (error) {
      if (!controller.signal.aborted) setNotice(errorMessage(error, registering, admin))
    } finally {
      submission.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <section className={registering ? 'auth-scene' : 'ticketflow-login'}>
      {registering && (
        <div className="auth-intro">
          <p className="text-3xl font-bold tracking-tight sm:text-4xl">Discover. Book. Experience.</p>
          <p>Explore concerts, workshops and more, then keep all your tickets in one place.</p>
        </div>
      )}
      <div className={registering ? 'auth-form space-y-6' : 'ticketflow-login-panel'}>
        {registering ? (
          <div className="page-heading">
            <h1>{title}</h1>
            <p>Create your customer account to start booking tickets.</p>
          </div>
        ) : (
          <div className="ticketflow-login-heading">
            <h1 className="ticketflow-login-ring"><span>{title}</span></h1>
            <p className="ticketflow-login-display" aria-hidden="true">{admin ? 'Own the show.' : 'Shine on.'}<br />Sign in.</p>
            <p className="ticketflow-login-summary">{admin ? 'Sign in with your administrator account to manage events and ticket inventory.' : 'Discover. Book. Experience.'}</p>
          </div>
        )}
        {mode === 'customer' && state?.registered === true && (
          <p role="status" className="rounded-lg bg-success/10 p-3 text-sm">Your account is ready. Log in to continue.</p>
        )}
        {notice && <ErrorState message={notice} />}
        <form className={registering ? 'space-y-4' : 'ticketflow-login-fields'} noValidate onSubmit={submit}>
          {registering && <Input label="Name" name="name" autoComplete="name" required error={errors.name} />}
          <Input label="Email" name="email" type="email" autoComplete="email" placeholder={registering ? undefined : 'you@example.com'} required error={errors.email} />
          <div className={registering ? undefined : 'ticketflow-password'}>
            <Input id={passwordId} label="Password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} placeholder={registering ? undefined : 'Your password'} required error={errors.password} />
            {!registering && (
              <button type="button" className="ticketflow-password-toggle" aria-controls={passwordId} onClick={() => setShowPassword((visible) => !visible)}>
                <span className="sr-only">{showPassword ? 'Hide password' : 'Show password'}</span>
                <span aria-hidden="true">{showPassword ? 'Hide' : 'Show'}</span>
              </button>
            )}
          </div>
          <Button type="submit" className={registering ? 'w-full' : 'ticketflow-login-submit'} isLoading={pending}>{registering ? title : 'Log in'}</Button>
        </form>
        <div className={registering ? 'space-y-3 text-sm' : 'ticketflow-login-links'}>
          {admin ? <Link className={linkStyle} to="/login">Back to Customer Login</Link> : (
            <p>
              {registering ? 'Already have an account? ' : 'New? '}
              <Link className={linkStyle} to={registering ? '/login' : '/register'}>
                {registering ? 'Log in' : 'Create account'}
              </Link>
            </p>
          )}
          {mode === 'customer' && <Link className={linkStyle} to="/admin/login" state={{ from }}>Administrator? Admin Login</Link>}
        </div>
      </div>
      {!registering && <HoloPass admin={admin} />}
    </section>
  )
}
