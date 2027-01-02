import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { AuthForm, type AuthMode } from './AuthForm'

/** Signing in on top of the page keeps the chosen seats in place. */
export function AuthDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<AuthMode>('login')
  const isLogin = mode === 'login'

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="auth-title" onClose={onClose}>
      <h2 id="auth-title">{isLogin ? 'Log in to keep these seats' : 'Create an account'}</h2>
      <AuthForm key={mode} mode={mode} onDone={onDone} />
      <p>
        <button className="link" onClick={() => setMode(isLogin ? 'register' : 'login')}>
          {isLogin ? 'Create an account' : 'I already have an account'}
        </button>
        {isLogin && <Link className="link" to="/forgot-password">Forgot password</Link>}
      </p>
      <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
    </dialog>
  )
}
