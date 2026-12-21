import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';

// The third provider, and the one that proves the engine is not about forges.
// An agent API is not a forge: its writes are billable artifacts, its "labels"
// are message appends, and its most common burst is not a thousand issue edits
// but a thousand embedding calls for one document.
//
// The four classes still answer it, because they were never about GitHub:
//
//   read        listing models, reading a run's status
//   squashable  embeddings for one model, messages appended to one thread, files
//               added to one vector store - independent parts, one call with the
//               union, and the union is the same result
//   coalescible an assistant's settings, a thread delete, and a chat completion
//               that names its conversation - one identity, last write wins,
//               and the superseded completion is cancelled because its tokens
//               are still arriving
//   serial      a completion without a named conversation, a run, a file upload
//               - a fresh artifact every call, billable every time, and a
//               repeat is a second charge
//
// The subject is the credential, because that is what an agent API counts
// against: the organization and project key, not the conversation.
const MODEL_OF = (operation) => operation?.payload?.model ?? operation?.model ?? 'default';

export const openaiAgents = createClassifier({
  id: 'openai-agents',
  reads: ['GET'],
  subject: {
    kind: 'token',
    why: 'OpenAI counts rate limits per organization and project key',
  },
  rules: [
    {
      methods: ['POST'],
      pattern: /^\/v1\/embeddings$/,
      class: OP_CLASS.SQUASHABLE,
      identity: IDENTITY.INFERRED,
      // The payload IS the input array, so a squash is the concatenation the
      // caller would have written by hand. A different model is a different
      // vector space, so it is a different key and never merged across.
      key: (_match, _query, operation) => `embeddings:${MODEL_OF(operation)}`,
      // An embedding call is billed per input, not per request, so the weight is
      // the number of inputs. Forty inputs are forty units however they arrive,
      // which is what makes a merged call cost the same as the calls it replaced.
      weight: (_match, _query, operation) => {
        const input = Array.isArray(operation?.payload) ? operation.payload : operation?.payload?.input;
        return Array.isArray(input) ? Math.max(1, input.length) : 1;
      },
      why: 'embeddings are independent, so N inputs are one call with the union',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/threads\/([^/]+)\/messages$/,
      class: OP_CLASS.SQUASHABLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `messages:${m[1]}`,
      why: 'a thread is append-only, so N appends are one call with the union',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/vector_stores\/([^/]+)\/files$/,
      class: OP_CLASS.SQUASHABLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `vsfiles:${m[1]}`,
      why: 'adding files to a store is additive, so N adds are one call with the union',
    },
    {
      methods: ['PATCH', 'POST'],
      pattern: /^\/v1\/assistants\/([^/]+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `assistant:${m[1]}`,
      why: 'assistant settings are replaced whole, so only the last set survives',
    },
    {
      methods: ['DELETE'],
      pattern: /^\/v1\/threads\/([^/]+)$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `thread:${m[1]}`,
      why: 'a delete is idempotent, so the last one is the same as the first',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/threads\/([^/]+)\/runs$/,
      class: OP_CLASS.SERIAL,
      why: 'a run is an artifact and billable, so a repeat is a second run',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/chat\/completions$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.DECLARED,
      abort: true,
      // A completion is one turn only when the caller says which conversation
      // it belongs to. Without a name it falls through to the serial rule below,
      // because two unnamed completions are two charges, not one turn.
      when: (_match, _query, operation) => typeof operation?.payload?.conversation === 'string' && operation.payload.conversation.length > 0,
      key: (_match, _query, operation) => `turn:${operation.payload.conversation}`,
      why: 'a newer turn in one conversation supersedes the generation still streaming',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/(chat\/completions|responses|completions)$/,
      class: OP_CLASS.SERIAL,
      why: 'a completion without a named conversation is a fresh artifact and a second charge',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/files$/,
      class: OP_CLASS.SERIAL,
      why: 'an upload is an artifact with its own id, so a repeat is a second file',
    },
  ],
});
