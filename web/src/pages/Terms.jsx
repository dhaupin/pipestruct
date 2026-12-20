/**
 * pages/Terms.jsx - the terms for this site.
 *
 * pipestruct is MIT-licensed software documented here. The page says what that
 * licence already says, in the reader's words, and nothing it does not: no
 * warranty, no support promise, and no claim that a passing gate is a security
 * guarantee for the tree you run it on.
 */
import { Link } from 'react-router-dom'
import usePageMeta from '../hooks/usePageMeta.js'
import site, { routeMeta } from '../site.js'

export default function Terms() {
  const meta = routeMeta('/terms')
  usePageMeta({ siteUrl: site.url, path: '/terms', title: meta.title, description: meta.description })
  return (
    <section className="section">
      <div className="wrap legal">
        <h1>Terms</h1>

        <h2>Licence</h2>
        <p>
          pipestruct is released under the MIT licence. You may use, copy, modify, merge, publish,
          distribute, sublicense and sell copies of it, provided the copyright notice and the
          permission notice travel with it.
        </p>

        <h2>No warranty</h2>
        <p>
          The software is provided as is, without warranty of any kind, express or implied. The
          authors are not liable for any claim, damage or other liability arising from it or from
          its use. That is the whole of the promise, and the licence is the document that makes it.
        </p>

        <h2>What a passing gate means</h2>
        <p>
          A green run means the checks in this repository found nothing. It does not mean the tree
          you point them at is secure, and it does not mean an extension you accept is safe. The
          layer check reads source rather than running it, the classifier refuses an unrecognised
          write, and the budget refuses at its cap - those are the properties this project tests.
          Your threat model is yours.
        </p>

        <h2>This site</h2>
        <p>
          These pages describe the software. They are not a contract for support, an SLA, or a
          statement about any deployment you build with it.
        </p>

        <p className="legal-back">
          <Link to="/" className="btn btn-ghost">Back home</Link>
        </p>
      </div>
    </section>
  )
}
