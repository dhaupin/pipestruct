/**
 * pages/Privacy.jsx - what this site collects, which is nothing.
 *
 * Every claim here is checkable against the shipped tree: the pages are
 * prerendered HTML, there is no analytics script, no third-party font and no
 * cookie. The theme switch writes two keys to localStorage and that is the
 * whole of the client-side state.
 */
import { Link } from 'react-router-dom'
import usePageMeta from '../hooks/usePageMeta.js'
import site, { routeMeta } from '../site.js'

export default function Privacy() {
  const meta = routeMeta('/privacy')
  usePageMeta({ siteUrl: site.url, path: '/privacy', title: meta.title, description: meta.description })
  return (
    <section className="section">
      <div className="wrap legal">
        <h1>Privacy</h1>

        <h2>Nothing is collected</h2>
        <p>
          There is no analytics script on this site, no pixel, no heat map and no third-party
          request of any kind. The pages are prerendered HTML served from a static host; the only
          requests a reader makes are for the page and its own assets.
        </p>

        <h2>No cookies</h2>
        <p>
          This site sets no cookie. The theme switch stores your two choices - light or dark, and a
          paint scheme - in your browser's localStorage under the keys <code>site-theme</code> and{' '}
          <code>site-paint-scheme</code>. Nothing reads them but the page, and nothing sends them
          anywhere.
        </p>

        <h2>No accounts, no forms</h2>
        <p>
          There is nothing to sign up for and no field to fill in. The only outbound links are to
          the repository, the package registry and the docs, and they leave this site when you
          follow them.
        </p>

        <h2>Server logs</h2>
        <p>
          The static host may keep its own access logs under its operator's policy. This project
          does not read them, join them to anything, or add a client-side identifier that would make
          them more revealing than they already are.
        </p>

        <p className="legal-back">
          <Link to="/" className="btn btn-ghost">Back home</Link>
        </p>
      </div>
    </section>
  )
}
