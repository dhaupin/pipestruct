import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';

// The fourth consumer, and the one that is a different *kind* of service again:
// not a forge (github-rest), not a payments API (stripe-rest), not an agent
// (openai-agents) - a package registry. Coreforge publishes to npm, PyPI,
// crates.io and a container registry from one release, and each of those has a
// rule the others do not:
//
// 1. A published version is immutable. npm and crates.io will not take
//    `pkg@1.0.0` twice, PyPI will not reuse a filename, and a container digest
//    names its own bytes. So a plan that carries the same version twice is a
//    caller bug that the registry answers with a refusal and a flagged account,
//    and `immutableKey` makes the plan refuse it first, naming both operations.
//
// 2. The subject is not one thing. npm counts per token, PyPI and crates.io per
//    account, a container registry per address. One release therefore spends
//    from three rows, which is why a subject may be declared per rule and a plan
//    carries the kind on each call.
//
// 3. A tag is a pointer and a digest is a fact. `PUT /v2/:name/manifests/latest`
//    is last-write-wins, so it coalesces; `PUT /v2/:name/manifests/sha256:...`
//    is content-addressed, so it is serial and immutable. The same route shape
//    is two different writes, and the path tells them apart.
const version = (operation) => {
  const payload = operation?.payload;
  if (!payload || typeof payload !== 'object') return null;
  return payload.version ?? payload.versionName ?? null;
};

const cratesSubject = {
  kind: 'account',
  why: 'crates.io counts uploads per account and wants a User-Agent with contact details',
};
const pypiSubject = { kind: 'account', why: 'PyPI counts uploads per account, and a filename is never reused' };
const npmSubject = { kind: 'token', why: 'npm counts per token, and a publish is rate-limited per account' };
const dockerSubject = {
  kind: 'address',
  why: 'a registry counts pulls per address, so a CI fleet behind one egress shares one budget',
};

export const registry = createClassifier({
  id: 'registry',
  reads: ['GET', 'HEAD'],
  rules: [
    // --- npm ---------------------------------------------------------------
    {
      // A tarball publish. One version, one artifact, and no second copy ever.
      methods: ['PUT'],
      pattern: /^\/(@[^/]+\/[^/]+|[^/@][^/]*)$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: npmSubject,
      immutableKey: (m, _q, operation) => `npm:${m[1]}@${version(operation) ?? 'unknown'}`,
      why: 'a published version is immutable, so a second copy of it is refused, not merged',
    },
    {
      // A dist-tag is a pointer, so the last write is the tag.
      methods: ['PUT'],
      pattern: /^\/-\/package\/([^/]+)\/dist-tags\/([^/]+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      subject: npmSubject,
      key: (m) => `npm-dist-tag:${m[1]}:${m[2]}`,
      why: 'a dist-tag points at one version, so the newest write is the tag',
    },
    {
      // Unpublishing is one-shot and irreversible in the window npm allows.
      methods: ['DELETE'],
      pattern: /^\/([^/]+)\/-\/rev\/([^/]+)$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: npmSubject,
      immutableKey: (m) => `npm-unpublish:${m[1]}@${m[2]}`,
      why: 'an unpublish names one revision, and a second attempt names nothing',
    },

    // --- PyPI (twine) ------------------------------------------------------
    {
      methods: ['POST'],
      pattern: /^\/legacy\/?(?:\?.*)?$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: pypiSubject,
      immutableKey: (_m, _q, operation) => `pypi:${operation?.payload?.name ?? 'unknown'}@${version(operation) ?? 'unknown'}`,
      why: 'PyPI never reuses a filename, so an upload is an artifact and a repeat is a refusal',
    },

    // --- crates.io ---------------------------------------------------------
    {
      methods: ['PUT'],
      pattern: /^\/api\/v1\/crates\/new$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: cratesSubject,
      immutableKey: (_m, _q, operation) => `crates:${operation?.payload?.name ?? 'unknown'}@${version(operation) ?? 'unknown'}`,
      why: 'a crate version is immutable, and crates.io rate-limits uploads hard',
    },
    {
      // Yank and unyank are the same field on the same version.
      methods: ['PUT', 'DELETE'],
      pattern: /^\/api\/v1\/crates\/([^/]+)\/([^/]+)\/yank$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      subject: cratesSubject,
      key: (m) => `crates-yank:${m[1]}:${m[2]}`,
      why: 'yank and unyank set one flag on one version, so the last write is the flag',
    },

    // --- a container registry (distribution v2) ----------------------------
    {
      // Starting an upload is a session, and sessions do not merge.
      methods: ['POST'],
      pattern: /^\/v2\/(.+)\/blobs\/uploads\/?$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: dockerSubject,
      why: 'an upload session is stateful, so two of them are two sessions',
    },
    {
      // Chunks arrive in order, and the order is the content.
      methods: ['PATCH'],
      pattern: /^\/v2\/(.+)\/blobs\/uploads\/([^/]+)$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: dockerSubject,
      why: 'a chunk is appended to a session, so the order is the artifact',
    },
    {
      // Committing a blob names its digest, and a digest names its bytes.
      methods: ['PUT'],
      pattern: /^\/v2\/(.+)\/blobs\/uploads\/([^/]+)$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: dockerSubject,
      immutableKey: (m, query) => `docker-blob:${m[1]}@${query.digest ?? 'unknown'}`,
      why: 'a blob is content-addressed, so the digest is the identity and a repeat is the same blob',
    },
    {
      // A manifest by digest is a fact; a manifest by tag is a pointer.
      methods: ['PUT'],
      pattern: /^\/v2\/(.+)\/manifests\/(sha256:[0-9a-f]{64})$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DERIVED,
      subject: dockerSubject,
      immutableKey: (m) => `docker-manifest:${m[1]}@${m[2]}`,
      why: 'a manifest named by digest is content-addressed, so the digest is the identity',
    },
    {
      methods: ['PUT'],
      pattern: /^\/v2\/(.+)\/manifests\/([^/]+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      subject: dockerSubject,
      key: (m) => `docker-tag:${m[1]}:${m[2]}`,
      why: 'a tag points at one manifest, so the newest push is the tag',
    },
  ],
});

export default registry;
