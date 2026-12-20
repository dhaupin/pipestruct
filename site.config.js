/**
 * site.config.js - THE site identity, authored once, read everywhere.
 *
 * This is the one file an adopter edits for identity. Everything else derives
 * from it: the JS surfaces import it directly (no generation, no drift), and
 * `npm run sync` fans the non-JS surfaces out of it (web/ssr.config.js,
 * docs/freestruct.config.yml, docs/_config.yml,
 * web/public/site.webmanifest). The brand census gate refuses an identity
 * literal that lives anywhere else, so "replace every YOUR... value" is
 * mechanical, not a manual hunt across three languages.
 *
 * If the nearest package.json is `"type": "commonjs"` (a tree whose own tool
 * half is CJS), export with `module.exports =` instead of `export default`:
 * Node loads `.js` by the tree's module type, so the wrong shape for the tree
 * is a parse error. The shell reads both (coreforge#218).
 *
 * Named site.config.js, not pipestruct.config.js, on purpose: the config is
 * named for the CONCERN (the site), never the tool. prestruct reads
 * web/ssr.config.js and freestruct discovers docs/freestruct.config.yml - both
 * engine-owned, both DERIVED here. Since freestruct's 1.6 release the YAML
 * is optional: that engine reads this file directly when the YAML is
 * absent.
 * prestruct has no such fallback on purpose - its adapter carries the site's
 * own pages/seo.js overrides, which the engine cannot infer from an identity.
 * A product-named config would force those
 * engines to depend on this repo; this shape keeps the dependency pointing
 * from shell to engines, never the reverse (the derivation model, PRD 5.1).
 *
 * The docs identity (docs/_config.yml, freestruct.config.yml) and the landing
 * identity (ssr.config.js, webmanifest) come from ONE block below, so
 * the landing and the docs cannot disagree about who they are.
 */
const npmUrl = 'https://www.npmjs.com/package/pipestruct'

export default {
  // --- identity -----------------------------------------------------------
  name: 'pipestruct',
  wordmark: { accent: 'pipe', rest: 'struct' },
  badge: '',
  tagline: 'An engine for extensions that need to do dangerous things safely.',
  description:
    'A broker of privileged operations for extensions: throttle, coalesce, pace and render a pipe, with a receipt for every decision.',
  url: 'https://pipestruct.creadev.org',
  docsOnly: false,
  // Which registries this tree publishes to: npm is the default, and the
  // publish lane is rendered from the set.
  // refuseZero: the 0.x publish refusal, opt-in. Off, because most projects
  // start at 0.x and the refusal was a family policy, not a safety property.
  release: { publishers: [], refuseZero: false },
  repo: 'https://github.com/dhaupin/pipestruct',
  npm: npmUrl,
  author: 'dhaupin',
  license: 'MIT',
  keywords:
    'pipestruct',

  // AI-crawler policy: prestruct writes dist/robots.txt from this block.
  robots: { aeo: { aiBots: 'allow' } },

  // The maker line + org (footer + the docs layout's provenance row).
  maker: { label: 'Creadev.org', url: 'https://github.com/dhaupin' },
  org: { name: 'Creadev.org', url: 'https://github.com/dhaupin' },

  // --- docs ---------------------------------------------------------------
  // docsUrl is the full public docs URL; docsHost is the Jekyll `url` (the
  // freestruct layer reads host + path separately).
  profile: 'landing',

  mount: {
    path: '/',
    mode: 'root',
  },

  // The docs half is NOT part of this stamp: pipestruct already ships its docs
  // rig at the repo root (docs/, the freestruct lane, its own frontmatter and
  // style gates). `enabled: false` keeps `sync` from writing a second docs tree
  // here; the URL stays declared because the landing links to it and the two
  // halves must never disagree about where the docs live.
  docs: {
    enabled: false,
    title: 'pipestruct docs',
    url: 'https://docs.creadev.org/pipestruct',
    host: 'https://docs.creadev.org',
    baseurl: '/pipestruct',
  },

  // --- theme --------------------------------------------------------------
  // The two axes as data. themeKey/schemeKey are protocol constants shared by
  // the pre-paint bootstrap, both switches, and the docs layout - they are NOT
  // brand, so they stay stable across rebrands.
  layout: {
    kit: 'default',
  },

  theme: {
    pack: 'default',
    themeKey: 'site-theme',
    schemeKey: 'site-paint-scheme',
    defaultMode: 'light',
    defaultScheme: 'petrol',
  },

  // --- build lifecycle (the site's engine runs inside the shell) ----------
  build: {
    prebuild: [],
    check: [],
    verify: [],
  },

  // --- performance budget (gzip KB) ----------------------------------------
  performance: {
    jsKb: 200,
    cssKb: 30,
  },

  // --- nav vocabulary -----------------------------------------------------
  // ONE list the header, the burger sidebar, and the footer all render from.
  // 'site' = internal route (NavLink-active); 'out' = external surface (the
  // header GitHub icon replaces this entry's label there; the footer still
  // renders the text link).
  nav: [
    { label: 'Home', to: '/', end: true, group: 'site' },
    { label: 'Why', to: '/why', group: 'site' },
    { label: 'What', to: '/what', group: 'site' },
    { label: 'How', to: '/how', group: 'site' },
    { label: 'Kit', to: '/kit', group: 'site' },
    { label: 'Docs', href: 'https://docs.creadev.org/pipestruct/', group: 'out' },
    ...(npmUrl ? [{ label: 'npm', href: npmUrl, group: 'out' }] : []),
    { label: 'GitHub', href: 'https://github.com/dhaupin/pipestruct', group: 'out' },
  ],
  // Footer-only extras (legal + provenance). Keep legal labels smaller than
  // the nav; provenance links belong in the footer, not the header.
  footerExtras: [
    { label: 'Terms', href: '/terms' },
    { label: 'Privacy', href: '/privacy' },
  ],

  // --- suite launcher -----------------------------------------------------
  // One list feeds both headers; the launcher sits LEFT of the burger.
  // A site with no suite ships an empty list and renders nothing.
  apps: [],

  // --- routes -------------------------------------------------------------
  // One entry per Route in web/src/AppLayout.jsx; drives the sitemap, the
  // prerender list, and the per-page meta. `title`/`description` are the
  // canonical per-route meta; the page component may override via usePageMeta.
  routes: [
    {
      path: '/',
      priority: '1.0',
      changefreq: 'monthly',
      meta: {
        title: 'pipestruct - an engine for extensions that do dangerous things',
        description:
          'A broker of privileged operations: an extension asks the frame for the dangerous part and never holds it. Every decision leaves a receipt.',
      },
    },
    {
      path: '/why',
      priority: '0.8',
      changefreq: 'monthly',
      meta: {
        title: 'Why a broker - the extension that holds the credential is the bug',
        description:
          'Handing every extension the token, the socket and the retry budget is how a policy gets forgotten. What a broker changes, and what it costs.',
      },
    },
    {
      path: '/what',
      priority: '0.8',
      changefreq: 'monthly',
      meta: {
        title: 'What ships - packs, five layers, four levers, nine stages',
        description:
          'The parts: packs as the extension surface, five layers that cap what a module may do, four levers, five renderings, nine stages and a closed refusal registry.',
      },
    },
    {
      path: '/how',
      priority: '0.8',
      changefreq: 'monthly',
      meta: {
        title: 'How to adopt it - three files to a pack, four verbs to a gate',
        description:
          'Write a manifest, a pipe and a README, then let the linter, the layer check, the audit and the publish stage refuse what does not hold.',
      },
    },
    {
      path: '/kit',
      priority: '0.6',
      changefreq: 'monthly',
      meta: {
        title: 'Style guide - every primitive this site renders',
        description:
          'Color, type, forms, feedback, overlays, media, tooltips and icons on one page: the theme as a contract you can look at, not a mood board.',
      },
    },
    {
      path: '/terms',
      priority: '0.3',
      changefreq: 'yearly',
      meta: {
        title: 'Terms - MIT licence, no warranty, and what a green gate means',
        description:
          'The MIT licence in plain words, the absence of a warranty, and why a passing gate is not a promise that the tree you run it on is secure.',
      },
    },
    {
      path: '/privacy',
      priority: '0.3',
      changefreq: 'yearly',
      meta: {
        title: 'Privacy - nothing collected, no cookies, no third-party requests',
        description:
          'No analytics, no cookies and no third-party requests. The two localStorage keys the theme switch writes, and why nothing else is stored.',
      },
    },
  ],

  // The static 404 the host serves every miss; the shape + copy match
  // pages/NotFound.jsx so the host-not-found and the hydrate-not-found read
  // as one page, not two.
  notFound: {
    heading: '404',
    body: 'That page does not exist here.',
    primaryCta: { label: 'Back home', href: '/' },
  },
}
