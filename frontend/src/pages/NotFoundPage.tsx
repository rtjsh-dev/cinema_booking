import { Link } from 'react-router'
import { useTitle } from '../lib/hooks'

export function NotFoundPage() {
  useTitle('Page not found')
  return (
    <div className="message">
      <h1>This reel is missing</h1>
      <p>There is no page at this address.</p>
      <Link className="button solid" to="/" viewTransition>See what’s on</Link>
    </div>
  )
}
