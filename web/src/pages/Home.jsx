/**
 * pages/Home.jsx - the landing.
 *
 * The structure is the shell's (hero, code block, cards, closing strip); the
 * words are pipestruct's. Every claim here is one the repository already
 * enforces - the levers, the renderings, the nine stages and the refusal
 * registry are code, not copy.
 */
import usePageMeta from '../hooks/usePageMeta.js'
import site, { routeMeta } from '../site.js'

const LEVERS = [
  ['budget', 'A subject has a limit and a call spends its weight. A full row defers for one window; it never drops the work.'],
  ['coalesce', 'Many writes of one key become one, and a superseded write is a cancellation the caller has to perform.'],
  ['squash', 'Many writes of one tree become one commit, so a branch is not a hundred forge calls.'],
  ['pace', 'Serial work is spaced, Retry-After is obeyed, and a burst waits instead of getting the account banned.'],
]

const RENDERINGS = [
  ['virtual', 'A channel with no socket. Every test and every audit runs here.'],
  ['file', 'A local write, atomic, carrying the same receipt as any other rendering.'],
  ['srv', 'An out-of-process worker: one pack, its own process, events and nothing else.'],
  ['http', 'A real call, armed only with an injected transport.'],
  ['forge', 'A provider API: GitHub REST, Stripe, an agent API, a package registry.'],
]

const STAGES = [
  ['ci', 'before', 'A gate that may refuse the run'],
  ['ci', 'during', 'The step that acts'],
  ['ci', 'after', 'Observation only'],
  ['publish', 'before', 'The publish gate this repository ships through'],
  ['publish', 'during', 'The cut itself'],
  ['publish', 'after', 'What the registry served'],
  ['request', 'before', 'Classify, grant, budget'],
  ['request', 'during', 'Render and forward'],
  ['request', 'after', 'The receipt'],
]

export default function Home() {
  const meta = routeMeta('/')
  usePageMeta({ siteUrl: site.url, path: '/', title: meta.title, description: meta.description })
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <p className="eyebrow">{site.name}</p>
          <h1>{site.tagline}</h1>
          <p className="lede">{site.description}</p>
          <div className="cta-row">
            <a className="btn btn-primary" href={`${site.docs.url}/`}>Read the docs</a>
            <a className="btn btn-ghost" href={site.repo}>See the repo</a>
          </div>
          <pre className="code"><span className="cm"># a pack is a manifest, a pipe and a README</span>{'\n'}
            <span className="k">$</span> pipestruct lint packs{'\n'}
            <span className="k">$</span> pipestruct layers .{'\n'}
            <span className="k">$</span> pipestruct audit --trace labs/trace.json{'\n'}
            <span className="cm"># the extension asks; the frame holds the privilege</span>
          </pre>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2 className="section-title">Extensions do not get privilege</h2>
          <p className="sub">
            They get access to a level of the frame: routing, egress, scheduling, state, a port. Each
            level is a layer, each layer caps what a module may ever hold, and the registry decides
            who holds which level over which object. That is what makes it safe to accept an
            extension from someone you have never met.
          </p>
          <div className="grid">
            <article className="card">
              <h3>The four levers</h3>
              <p>
                Budget, coalesce, squash and pace. They are pure functions over a fixed list of
                events, so a property is tested without a clock and without a socket.
              </p>
            </article>
            <article className="card">
              <h3>The five renderings</h3>
              <p>
                One pipe renders as a virtual channel, a file, a worker process, an HTTP call or a
                forge call. The first three never dial; the last two refuse while unarmed.
              </p>
            </article>
            <article className="card">
              <h3>One contract, three sizes</h3>
              <p>
                A gate that refuses a bad payload. A firewall with an egress bound to one repository.
                A mesh where each tenant has its own pipes, credentials and repositories.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2 className="section-title">The levers and the renderings</h2>
          <p className="sub">
            A rule names the lever; the frame owns the arithmetic. Nothing here needs a clock, a
            socket or a credential to be tested.
          </p>
          <div className="grid">
            <article className="card">
              <h3>Levers</h3>
              <ul className="card-list">
                {LEVERS.map(([name, text]) => (
                  <li key={name}><code>{name}</code> - {text}</li>
                ))}
              </ul>
            </article>
            <article className="card">
              <h3>Renderings</h3>
              <ul className="card-list">
                {RENDERINGS.map(([name, text]) => (
                  <li key={name}><code>{name}</code> - {text}</li>
                ))}
              </ul>
            </article>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2 className="section-title">Nine stages</h2>
          <p className="sub">
            Before, during and after around CI, a publish and a request. A <code>before</code> may
            refuse, a <code>during</code> may act, an <code>after</code> may only observe. A gate that
            skips a required step is refused.
          </p>
          <div className="table-wrap">
            <table className="attacks">
              <thead>
                <tr><th scope="col">lifecycle</th><th scope="col">phase</th><th scope="col">what it may do</th></tr>
              </thead>
              <tbody>
                {STAGES.map(([life, phase, text]) => (
                  <tr key={`${life}-${phase}`}>
                    <td className="mod">{life}</td>
                    <td className="mod">{phase}</td>
                    <td><span className="what">{text}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="band thesis">
        <div className="wrap">
          <p className="band-line">
            A pack written anywhere is a manifest and a pipe. The same gate checks it, the same
            registry grants it, and <span className="accent">being shipped here confers nothing</span>.
          </p>
        </div>
      </section>

      <section className="section band-cta">
        <div className="wrap">
          <h2>A refusal is a receipt, not a shrug</h2>
          <p className="sub">
            Every refusal is a registered code, and an unregistered code is itself a refusal, so a
            typo cannot become a logged finding. The write-ahead trace records the decision,{' '}
            <code>audit</code> reads it offline and checks the five properties, and{' '}
            <code>replay</code> re-runs the recorded decisions against the virtual rendering, so a
            run is reproducible without spending a call.
          </p>
          <div className="cta-row">
            <a className="btn btn-primary" href={`${site.docs.url}/reference/what-it-is`}>What it is</a>
            <a className="btn btn-ghost" href={`${site.docs.url}/reference/stages`}>The nine stages</a>
            <a className="btn btn-ghost" href={`${site.docs.url}/reference/writing-a-pack`}>Write a pack</a>
          </div>
        </div>
      </section>
    </>
  )
}
