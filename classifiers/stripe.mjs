import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';

// The second consumer, and the one that proves the engine is not shaped around
// GitHub. Stripe differs in the two ways that matter:
//
// 1. POST is both create and update. `POST /v1/charges` is an artifact, and
//    `POST /v1/customers/cus_1` edits one customer. A classifier keyed on the
//    method alone would have to pick one and be wrong half the time.
//
// 2. The client can name its own write with an `Idempotency-Key` header. That
//    is the identity GitHub makes you infer. A named artifact is still an
//    artifact (the name says "this is the same request", not "this is newer"),
//    so the class stays serial and only retry safety changes, which is exactly
//    what the engine's declared identity is for.
//
// Money is also the case where dropping a write is least acceptable, so the
// rules here lean the same way the engine does: anything unrecognised is
// serial, and only a route that is provably a replace is merged.
const RESOURCES = 'customers|payment_intents|subscriptions|products|prices|invoices|charges|refunds|payouts|transfers';

const header = (operation, name) => {
  const headers = operation?.headers;
  if (!headers || typeof headers !== 'object') return null;
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() === name) {
      return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
    }
  }
  return null;
};

export const stripeRest = createClassifier({
  id: 'stripe-rest',
  subject: {
    kind: 'account',
    why: 'Stripe counts per account, so a key from another account is another budget',
  },
  reads: ['GET'],
  declaredKey: (operation) => operation?.idempotencyKey ?? header(operation, 'idempotency-key'),
  rules: [
    {
      // An update. Last write wins on the object, which is what PATCH means
      // everywhere else and what POST means here.
      methods: ['POST'],
      pattern: new RegExp(`^/v1/(${RESOURCES})/([^/]+)$`),
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `stripe:${m[1]}:${m[2]}`,
      why: 'an object update is last-write-wins on the fields it sets',
    },
    {
      // A delete of the same object shares the key with its updates: the last
      // thing that happened to that object is what survives.
      methods: ['DELETE'],
      pattern: new RegExp(`^/v1/(${RESOURCES})/([^/]+)$`),
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m) => `stripe:${m[1]}:${m[2]}`,
      why: 'deleting an object twice deletes it once',
    },
    {
      // A create. Every call makes a new object, which is why it needs a name
      // before a retry can be safe.
      methods: ['POST'],
      pattern: new RegExp(`^/v1/(${RESOURCES})$`),
      class: OP_CLASS.SERIAL,
      why: 'a create is an artifact, and money is not re-runnable by guessing',
    },
    {
      // A state transition on an existing object: confirm, capture, cancel.
      // Each one is an event, and they do not commute.
      methods: ['POST'],
      pattern: /^\/v1\/[^/]+\/[^/]+\/(confirm|capture|cancel|pay|finalize|void|refund)$/,
      class: OP_CLASS.SERIAL,
      why: 'a state transition is an event, and transitions do not commute',
    },
    {
      methods: ['POST'],
      pattern: /^\/v1\/[^/]+\/[^/]+\/[^/]+$/,
      class: OP_CLASS.SERIAL,
      why: 'an action on a sub-resource is an artifact',
    },
  ],
});
