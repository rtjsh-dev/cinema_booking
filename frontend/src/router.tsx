import type { ComponentType } from 'react'
import { createBrowserRouter, Navigate, useLocation } from 'react-router'
import { Loading } from './components/Bits'
import { Layout } from './components/Layout'
import { useSession } from './lib/api'
import type { User } from './lib/types'
import { AccountPage } from './pages/AccountPage'
import { BookingPage } from './pages/BookingPage'
import { BookingsPage } from './pages/BookingsPage'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'

/** Gives a page the signed-in user, or sends the visitor to log in and back. */
function forUser(Page: ComponentType<{ user: User }>) {
  return function UserPage() {
    const session = useSession()
    const location = useLocation()
    if (session.user) return <Page key={session.user.id} user={session.user} />
    if (session.status === 'loading') return <Loading what="your account" />
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  }
}

// oxlint-disable-next-line react/only-export-components -- only shown when a page fails
function PageError() {
  return (
    <div className="message">
      <h1>The projector stopped</h1>
      <p>This page could not be shown. Reloading usually fixes it.</p>
      <button className="button solid" onClick={() => window.location.reload()}>Reload</button>
    </div>
  )
}

const auth = () => import('./pages/AuthPages')

// The pages in the menu are small and come with the site. Loaded on the first click, they would wait behind film pictures.
export const router = createBrowserRouter([
  {
    Component: Layout,
    HydrateFallback: () => <Loading what="page" />,
    children: [
      {
        ErrorBoundary: PageError,
        children: [
          { index: true, Component: HomePage },
          { path: 'films/:slug', lazy: async () => ({ Component: (await import('./pages/FilmPage')).FilmPage }) },
          { path: 'showtimes/:showtimeId', lazy: async () => ({ Component: (await import('./pages/ShowtimePage')).ShowtimePage }) },
          { path: 'bookings', Component: forUser(BookingsPage) },
          { path: 'bookings/:bookingId', Component: forUser(BookingPage) },
          { path: 'account', Component: forUser(AccountPage) },
          { path: 'admin', lazy: async () => ({ Component: forUser((await import('./pages/AdminPage')).AdminPage) }) },
          { path: 'login', lazy: async () => { const { AuthPage } = await auth(); return { element: <AuthPage key="login" mode="login" /> } } },
          { path: 'register', lazy: async () => { const { AuthPage } = await auth(); return { element: <AuthPage key="register" mode="register" /> } } },
          { path: 'forgot-password', lazy: async () => ({ Component: (await auth()).ForgotPasswordPage }) },
          { path: 'reset-password', lazy: async () => ({ Component: (await auth()).ResetPasswordPage }) },
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
])
