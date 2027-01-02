import { useMutation } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { AuthForm, PasswordField, type AuthMode } from '../components/AuthForm'
import { Loading, Notice } from '../components/Bits'
import { Projector } from '../components/Projector'
import { api, messageOf, useSession } from '../lib/api'
import { useTitle } from '../lib/hooks'
import { iris } from '../lib/iris'

export function AuthPage({ mode }: { mode: AuthMode }) {
  const isLogin = mode === 'login'
  const title = isLogin ? 'Log in' : 'Create account'
  useTitle(title)
  const { status } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  // Someone who was already logged in is sent on at once. Someone who logs in here gets to see the light open up.
  const [wasOut, setWasOut] = useState(false)
  if (status === 'out' && !wasOut) setWasOut(true)
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const entering = status === 'in' && wasOut
  useEffect(() => {
    if (!entering) return
    void iris('opens', document.querySelector('.projector-lens'), () => navigate(from, { replace: true, flushSync: true }))
  }, [entering, from, navigate])

  if (status === 'loading') return <Loading what="your account" />
  if (status === 'in' && !wasOut) return <Navigate to={from} replace />
  return (
    <Projector busy={busy || entering}>
      <h1>{title}</h1>
      {from.startsWith('/bookings') && <p>Your tickets are in your account.</p>}
      <AuthForm mode={mode} onBusy={setBusy} />
      <p className="links">
        <Link to={isLogin ? '/register' : '/login'} state={location.state} replace>{isLogin ? 'Create an account' : 'I already have an account'}</Link>
        {isLogin && <Link to="/forgot-password">Forgot password</Link>}
      </p>
    </Projector>
  )
}

export function ForgotPasswordPage() {
  useTitle('Reset password')
  const request = useMutation({ mutationFn: api.forgotPassword })
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    request.mutate(String(new FormData(event.currentTarget).get('email')))
  }
  return (
    <Projector busy={request.isPending}>
      <h1>Reset password</h1>
      {request.isSuccess ? (
        <p role="status">If {request.variables} has an account, a link to choose a new password is on its way. It works for 30 minutes.</p>
      ) : (
        <form className="form" onSubmit={onSubmit}>
          {request.error && <Notice>{messageOf(request.error)}</Notice>}
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          <button className="button solid" disabled={request.isPending}>Email me a link</button>
        </form>
      )}
      <p className="links"><Link to="/login">Back to log in</Link></p>
    </Projector>
  )
}

export function ResetPasswordPage() {
  useTitle('New password')
  const { hash } = useLocation()
  // The token sits behind the #, which browsers never send to a server or its logs.
  const [token] = useState(hash.slice(1))
  const reset = useMutation({ mutationFn: (password: string) => api.resetPassword(token, password) })
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    reset.mutate(String(new FormData(event.currentTarget).get('password')))
  }
  if (!token) return <Navigate to="/forgot-password" replace />
  return (
    <Projector busy={reset.isPending}>
      <h1>New password</h1>
      {reset.isSuccess ? (
        <><p role="status">Your password is changed.</p><Link className="button solid" to="/login">Log in</Link></>
      ) : (
        <form className="form" onSubmit={onSubmit}>
          {reset.error && <Notice>{messageOf(reset.error)} <Link to="/forgot-password">Get a new link</Link></Notice>}
          <PasswordField label="New password" isNew />
          <button className="button solid" disabled={reset.isPending}>Save password</button>
        </form>
      )}
    </Projector>
  )
}
