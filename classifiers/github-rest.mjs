import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';

// GitHub is the consumer this engine was written for, and the hard case: it
// has no idempotency keys, so every identity has to be inferred from the route.
// That is why its writes are so easy to duplicate and so hard to batch, and it
// is why the rules below are more specific than a provider that names its own
// writes.
//
// The four classes are the engine's. What is GitHub's is the routing:
//
//   read        GET, HEAD
//   squashable  adding labels, because the effect is a union
//   coalescible issue and pull request edits, file writes per ref, a label set
//               replaced whole, one label removed, lock and unlock
//   serial      issues, comments, pull requests, reviews, check runs, statuses,
//               merges, dispatches, releases, refs and tags
//
// The default for a write this does not recognise is serial, from the engine.
export const githubRest = createClassifier({
  id: 'github-rest',
  reads: ['GET', 'HEAD'],
  subject: {
    kind: 'token',
    why: 'GitHub counts the primary limit per token, so two tokens are two budgets',
  },
  rules: [
    {
      methods: ['PUT'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/labels$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `labels:${m[1]}/${m[2]}#${m[3]}`,
      why: 'a label set is replaced whole, so only the last set survives',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/labels$/,
      class: OP_CLASS.SQUASHABLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `labeladd:${m[1]}/${m[2]}#${m[3]}`,
      why: 'adding labels is additive, so N adds are one call with the union',
    },
    {
      methods: ['DELETE'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/labels\/([^/]+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `label:${m[1]}/${m[2]}#${m[3]}:${m[4]}`,
      why: 'removing one label twice removes it once',
    },
    {
      methods: ['PATCH'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `issue:${m[1]}/${m[2]}#${m[3]}`,
      why: 'an issue edit is last-write-wins on the fields it sets',
    },
    {
      methods: ['PUT', 'DELETE'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m, query) => `file:${m[1]}/${m[2]}:${query.ref ?? 'HEAD'}:${m[3]}`,
      why: 'a file write is last-write-wins per ref; a delete then a write is the write',
    },
    {
      methods: ['PUT', 'DELETE'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/lock$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `lock:${m[1]}/${m[2]}#${m[3]}`,
      why: 'locking is a flag, and the last caller wins',
    },
    {
      methods: ['PATCH'],
      pattern: /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `pull:${m[1]}/${m[2]}#${m[3]}`,
      why: 'a pull request edit is last-write-wins on the fields it sets',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/issues$/,
      class: OP_CLASS.SERIAL,
      why: 'every call is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/,
      class: OP_CLASS.SERIAL,
      why: 'a comment is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/pulls$/,
      class: OP_CLASS.SERIAL,
      why: 'a pull request is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/reviews$/,
      class: OP_CLASS.SERIAL,
      why: 'a review is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/comments$/,
      class: OP_CLASS.SERIAL,
      why: 'a review comment is an artifact',
    },
    {
      methods: ['PUT', 'POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/merge$/,
      class: OP_CLASS.SERIAL,
      why: 'a merge is the artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/actions\/workflows\/[^/]+\/dispatches$/,
      class: OP_CLASS.SERIAL,
      why: 'a dispatch starts a run',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/check-runs$/,
      class: OP_CLASS.SERIAL,
      why: 'a check run is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/check-suites$/,
      class: OP_CLASS.SERIAL,
      why: 'a check suite is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/statuses\/[^/]+$/,
      class: OP_CLASS.SERIAL,
      why: 'a commit status is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/deployments$/,
      class: OP_CLASS.SERIAL,
      why: 'a deployment is an artifact',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/releases$/,
      class: OP_CLASS.SERIAL,
      why: 'a release is an artifact',
    },
    {
      methods: ['POST', 'PATCH', 'DELETE'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/git\/refs(\/|$)/,
      class: OP_CLASS.SERIAL,
      why: 'a ref update is a fast-forward, so dropping one makes the next one fail',
    },
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/git\/tags$/,
      class: OP_CLASS.SERIAL,
      why: 'a tag object is an artifact',
    },
  ],
});
