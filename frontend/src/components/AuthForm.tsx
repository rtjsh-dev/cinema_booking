import { useMutation } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { api, messageOf } from '../lib/api'
import { Notice } from './Bits'
import { Icon } from './Icon'

export type AuthMode = 'login' | 'register'

/** A password that can be read back, because typing one blind on a phone goes wrong. */
export function PasswordField({ label, isNew }: { label: string; isNew?: boolean }) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className="field">
      <label htmlFor={id}>{label}{isNew && <small> at least 8 characters</small>}</label>
      <div className="password">
        <input
          id={id}
          name="password"
          type={shown ? 'text' : 'password'}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          autoCapitalize="none"
          spellCheck={false}
          minLength={isNew ? 8 : undefined}
          required
        />
        <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>
          <Icon name={shown ? 'hide' : 'show'} />
        </button>
      </div>
    </div>
  )
}

export function AuthForm({ mode, onDone, onBusy }: { mode: AuthMode; onDone?: () => void; onBusy?: (busy: boolean) => void }) {
  const isLogin = mode === 'login'
  const submit = useMutation({
    mutationFn: (form: FormData) => api.authenticate(mode, String(form.get('email')), String(form.get('password'))),
    onMutate: () => onBusy?.(true),
    onSuccess: onDone,
    onSettled: () => onBusy?.(false),
  })
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    submit.mutate(new FormData(event.currentTarget))
  }
  return (
    <form className="form" onSubmit={onSubmit}>
      {submit.error && <Notice>{messageOf(submit.error)}</Notice>}
      <label>Email<input name="email" type="email" autoComplete="email" required /></label>
      <PasswordField label="Password" isNew={!isLogin} />
      <button className="button solid" disabled={submit.isPending}>
        {isLogin ? (submit.isPending ? 'Logging in' : 'Log in') : (submit.isPending ? 'Creating account' : 'Create account')}
      </button>
    </form>
  )
}
